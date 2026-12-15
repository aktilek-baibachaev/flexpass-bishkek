// FlexPass · пилотный режим: Google Таблица + Apps Script вместо своего сервера (docs/PILOT.md).
// Как установить — pilot/README.md. PIN залов хранится только в листе settings, в коде его нет.
// Сайт читает состояние (GET ?action=state) и отправляет действия (POST, JSON как text/plain).
// Проверить без Google: node pilot/local_server.mjs (тот же код с имитацией Таблицы).

const TZ = "Asia/Bishkek";
const HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
const SHEETS = {
  gyms_live: ["gym_id", "people_now", "updated_at", "updated_by"],
  settings: ["gym_id", "name", "district", "type", "class", "capacity",
    "price_min", "price_max", "max_our_per_hour", "closed_hours", "pin"],
  bookings: ["code", "gym_id", "date", "hour", "price", "status", "created_at", "checked_in_at"],
};

// ---------- Один раз: создать листы (в редакторе выбрать setup → «Выполнить») ----------

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach((name) => {
    const head = SHEETS[name];
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    // Все ячейки — текст: даты, часы «21 22» и PIN не превращаются в числа
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat("@");
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
    sh.setFrozenRows(1);
  });
  // Пример зала с случайным PIN из 6 цифр — замените на настоящий зал (только с его согласия)
  if (rows("settings").length === 0) {
    const pin = String(100000 + Math.floor(Math.random() * 900000));
    appendText("settings", ["p1", "Пилот-зал 1", "Центр", "gym", "standard", "40", "200", "400", "2", "", pin]);
  }
}

// ---------- Чтение: GET ?action=state ----------

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || "state";
  if (action !== "state") return json({ ok: false, error: "Неизвестное действие" });
  return json(state());
}

function state() {
  const today = dayStr(0);
  return {
    ok: true,
    today: today,
    server_time: new Date().toISOString(),
    settings: rows("settings").map(publicGym), // без PIN
    gyms_live: rows("gyms_live").map((r) => ({ gym_id: r.gym_id, people_now: num(r.people_now), updated_at: r.updated_at })),
    bookings: rows("bookings").filter((r) => r.date >= today).map(publicBooking), // без имён и телефонов
    arrived_total: rows("bookings").filter((r) => r.status === "arrived").length, // для блока «Сейчас» на странице AI
  };
}

// ---------- Действия: POST {action, ...} ----------

const ACTIONS = { book: book, cancel: cancel, checkin: checkin, people: people, settings: saveSettings, check_pin: checkPinAction };

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json({ ok: false, error: "Неверный запрос" });
  }
  const handler = ACTIONS[body.action];
  if (!handler) return json({ ok: false, error: "Неизвестное действие" });
  const lock = LockService.getScriptLock(); // два телефона не запишут одновременно
  if (!lock.tryLock(10000)) return json({ ok: false, error: "Сервер занят, попробуйте ещё раз" });
  try {
    return json(handler(body));
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// Клиент: бронь. Загрузку и цену считает сайт; здесь — проверки, которые нельзя обойти.
function book(b) {
  const gym = findGym(b.gym_id);
  const code = String(b.code || "");
  const hour = Number(b.hour);
  const price = Number(b.price);
  if (!/^FP-[A-Z0-9]{4}$/.test(code)) fail("Неверный код брони");
  if (b.date !== dayStr(0) && b.date !== dayStr(1)) fail("Бронировать можно только на сегодня и завтра");
  if (HOURS.indexOf(hour) < 0) fail("Неверный час");
  if (b.date === dayStr(0) && hour < nowHour()) fail("Этот час уже прошёл");
  if (gym.closed_hours.indexOf(hour) >= 0) fail("Зал закрыл этот час");
  if (!(price >= gym.price_min && price <= gym.price_max)) fail("Цены зала изменились — обновите страницу");
  const all = rows("bookings");
  if (all.some((r) => r.code === code)) fail("Такой код уже есть — нажмите «Забронировать» ещё раз");
  const taken = all.filter((r) => r.gym_id === gym.id && r.date === b.date && num(r.hour) === hour && r.status !== "cancelled");
  if (taken.length >= gym.max_our_per_hour) fail("Наши места на этот час кончились");
  appendText("bookings", [code, gym.id, b.date, String(hour), String(price), "pending", new Date().toISOString(), ""]);
  return { ok: true, code: code };
}

// Клиент: отмена в любое время до начала часа. Оплата на месте, поэтому без денег (docs/SPEC.md §2.1 п.5)
function cancel(b) {
  const r = findBooking(b.code);
  if (r.status !== "pending") fail("Эту бронь уже нельзя отменить");
  const hoursLeft = (r.date === dayStr(0) ? 0 : 24) + num(r.hour) - nowHour() - nowMinute() / 60;
  if (hoursLeft <= 0) fail("Час брони уже начался — отменить нельзя");
  setCell("bookings", r.row, "status", "cancelled");
  return { ok: true };
}

// Зал: «Пришёл» (нужен PIN зала)
function checkin(b) {
  const gym = checkPin(b.gym_id, b.pin);
  const r = findBooking(b.code);
  if (r.gym_id !== gym.id) fail("Эта бронь — в другой зал");
  if (r.status === "arrived") fail("Этот код уже отмечен");
  if (r.status === "cancelled") fail("Бронь отменена клиентом");
  setCell("bookings", r.row, "status", "arrived");
  setCell("bookings", r.row, "checked_in_at", new Date().toISOString());
  return { ok: true, code: r.code, price: num(r.price) };
}

// Зал: «Сейчас в зале N» (нужен PIN зала)
function people(b) {
  const gym = checkPin(b.gym_id, b.pin);
  const n = Number(b.n);
  if (!(Number.isInteger(n) && n >= 0 && n <= gym.capacity)) fail("Число людей — от 0 до вместимости зала");
  const now = new Date().toISOString();
  const r = rows("gyms_live").filter((x) => x.gym_id === gym.id)[0];
  if (r) {
    setCell("gyms_live", r.row, "people_now", String(n));
    setCell("gyms_live", r.row, "updated_at", now);
  } else {
    appendText("gyms_live", [gym.id, String(n), now, "admin"]);
  }
  return { ok: true };
}

// Зал: цены, места в час, закрытые часы (нужен PIN зала)
function saveSettings(b) {
  const gym = checkPin(b.gym_id, b.pin);
  const min = Number(b.price_min);
  const max = Number(b.price_max);
  const quota = Number(b.max_our_per_hour);
  const closed = (b.closed_hours || []).map(Number);
  if (!(min > 0 && max >= min)) fail("Проверьте цены: минимальная больше 0, максимальная не меньше минимальной");
  if (!(Number.isInteger(quota) && quota >= 0)) fail("Мест в час — целое число, 0 или больше");
  if (closed.some((h) => HOURS.indexOf(h) < 0)) fail("Неверный час");
  setCell("settings", gym.row, "price_min", String(min));
  setCell("settings", gym.row, "price_max", String(max));
  setCell("settings", gym.row, "max_our_per_hour", String(quota));
  setCell("settings", gym.row, "closed_hours", closed.join(" "));
  return { ok: true };
}

function checkPinAction(b) {
  checkPin(b.gym_id, b.pin);
  return { ok: true };
}

// ---------- Помощники ----------

function fail(message) {
  throw new Error(message);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) fail(`Нет листа «${name}»: запустите setup`);
  return sh;
}

// Строки листа как объекты {колонка: текст}, row — номер строки в таблице
function rows(name) {
  const values = sheet(name).getDataRange().getDisplayValues();
  const head = values.shift();
  return values
    .map((r, i) => {
      const obj = { row: i + 2 };
      head.forEach((h, j) => { obj[h] = String(r[j]).trim(); });
      return obj;
    })
    .filter((r) => r[head[0]] !== "");
}

function appendText(name, values) {
  const sh = sheet(name);
  sh.getRange(sh.getLastRow() + 1, 1, 1, values.length).setNumberFormat("@").setValues([values]);
}

function setCell(name, row, column, value) {
  const col = SHEETS[name].indexOf(column) + 1;
  sheet(name).getRange(row, col, 1, 1).setNumberFormat("@").setValues([[value]]);
}

// «1 500» или «1500,5» из ячейки → число
function num(s) {
  return Number(String(s).replace(/\s/g, "").replace(",", "."));
}

function parseHours(s) {
  return String(s).split(/\D+/).filter((x) => x !== "").map(Number);
}

function gymFromRow(r) {
  return {
    row: r.row, id: r.gym_id, name: r.name, district: r.district, type: r.type, class: r.class,
    capacity: num(r.capacity), price_min: num(r.price_min), price_max: num(r.price_max),
    max_our_per_hour: num(r.max_our_per_hour), closed_hours: parseHours(r.closed_hours), pin: r.pin,
  };
}

function publicGym(r) {
  const g = gymFromRow(r);
  delete g.pin;
  delete g.row;
  return g;
}

function publicBooking(r) {
  return {
    code: r.code, gym_id: r.gym_id, date: r.date, hour: num(r.hour), price: num(r.price),
    status: r.status, created_at: r.created_at, checked_in_at: r.checked_in_at || null,
  };
}

function findGym(id) {
  const r = rows("settings").filter((x) => x.gym_id === String(id || ""))[0];
  if (!r) fail("Зал не найден");
  return gymFromRow(r);
}

function checkPin(gymId, pin) {
  const gym = findGym(gymId);
  if (!gym.pin || String(pin || "").trim() !== gym.pin) fail("Неверный PIN зала");
  return gym;
}

function findBooking(code) {
  const r = rows("bookings").filter((x) => x.code === String(code || ""))[0];
  if (!r) fail("Бронь не найдена");
  return r;
}

// Дата в Бишкеке: 0 — сегодня, 1 — завтра
function dayStr(plusDays) {
  return Utilities.formatDate(new Date(Date.now() + plusDays * 86400000), TZ, "yyyy-MM-dd");
}

function nowHour() {
  return Number(Utilities.formatDate(new Date(), TZ, "H"));
}

function nowMinute() {
  return Number(Utilities.formatDate(new Date(), TZ, "m"));
}
