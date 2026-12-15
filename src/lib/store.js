// Хранилище сайта: баланс, тариф, брони, настройки залов, «сейчас в зале».
// Один интерфейс для всего остального кода (docs/SPEC.md §7), два режима:
// - демо: localStorage этого браузера (PILOT_API_URL пустой);
// - пилот: Google Таблица через Apps Script (docs/PILOT.md). Состояние читаем раз в 30 секунд
//   и после каждого действия, чтение для страниц — синхронное, из последней копии.
import { START_BALANCE, PILOT_API_URL } from "./config.js";
import { gymShare, cancelTerms } from "./pricing.js";

// Проверка пилота на своём компьютере: http://localhost:5173/flexpass-bishkek/?pilot=local (npm run dev)
// (сервер-имитация: node pilot/local_server.mjs). Выключить: ?pilot=off
const LOCAL_TEST_API = "http://localhost:8001";
const mode = new URLSearchParams(location.search).get("pilot");
if (mode === "local") sessionStorage.setItem("fp_pilot_local", "1");
if (mode === "off") sessionStorage.removeItem("fp_pilot_local");
const API_URL = PILOT_API_URL
  || (sessionStorage.getItem("fp_pilot_local") && location.hostname === "localhost" ? LOCAL_TEST_API : "");

export const IS_PILOT = Boolean(API_URL);
const POLL_SECONDS = 30;

const KEYS = {
  balance: "fp_balance", tariff: "fp_tariff", bookings: "fp_bookings",
  settings: "fp_gym_settings", people: "fp_people_now", visits: "fp_marked_visits",
  mine: "fp_pilot_mine", // пилот: мои брони в этом браузере (на сервере нет имён)
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// Подписка на изменения: в этой вкладке и в других (событие storage —
// например, во вкладке «Зал» нажали +5, а вкладка «Клиент» сразу пересчитала цены).
const listeners = [];
const notify = () => listeners.forEach((cb) => cb());
window.addEventListener("storage", (e) => {
  if (e.key === null || e.key.startsWith("fp_")) notify();
});
// Возвращает функцию «отписаться» — её вызывает хук useStore, когда компонент исчезает
export function onChange(cb) {
  listeners.push(cb);
  return () => {
    const i = listeners.indexOf(cb);
    if (i >= 0) listeners.splice(i, 1);
  };
}

// ---------- Пилот: связь с Apps Script ----------

let pilot = { settings: [], live: {}, bookings: [], arrivedTotal: null, syncedAt: null, error: null };

// Прочитать состояние с сервера. Ошибка сети — оставляем последнюю копию и пишем, что связи нет.
export async function refresh() {
  if (!IS_PILOT) return;
  try {
    const res = await fetch(`${API_URL}?action=state`, { cache: "no-store" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    pilot = {
      settings: data.settings,
      live: Object.fromEntries(data.gyms_live.map((x) => [x.gym_id, { n: x.people_now, updated_at: x.updated_at }])),
      bookings: data.bookings,
      arrivedTotal: data.arrived_total ?? null, // старая версия Apps Script этого поля не отдаёт
      syncedAt: new Date(),
      error: null,
    };
  } catch (err) {
    pilot.error = `Нет связи с таблицей пилота: ${err.message}`;
  }
  notify();
}

// Отправить действие. Сервер ответил ошибкой — бросаем её текст, страница покажет его человеку.
async function send(body) {
  let data;
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // text/plain — без CORS preflight
      body: JSON.stringify(body),
    });
    data = await res.json();
  } catch (err) {
    throw new Error(`Нет связи с таблицей пилота (${err.message}). Попробуйте ещё раз.`);
  }
  await refresh();
  if (!data.ok) throw new Error(data.error || "Ошибка сервера");
  return data;
}

// Начать работу: в пилоте — первая загрузка и опрос раз в 30 секунд.
// Страницы сайта зовут start() каждая сама, а опрос нужен один: запоминаем первый запуск.
let starting = null;
export function start() {
  if (!IS_PILOT) return Promise.resolve();
  if (!starting) {
    starting = (async () => {
      await refresh();
      if (!pilot.syncedAt) throw new Error(pilot.error);
      setInterval(refresh, POLL_SECONDS * 1000);
    })();
    starting.catch(() => { starting = null; }); // не получилось — при следующем заходе попробуем снова
  }
  return starting;
}

export const pilotStatus = () => ({ syncedAt: pilot.syncedAt, error: pilot.error });
// Пилот: сколько всего реальных визитов с отметкой «Пришёл» (только число)
export const pilotArrivedTotal = () => pilot.arrivedTotal;

// Залы пилота из листа settings (реальные названия — только с согласия зала)
export const pilotGyms = () => pilot.settings.map((g) => ({ ...g }));

// PIN зала: только в этой вкладке (sessionStorage), сервер проверяет его при каждом действии
const pinOf = (gymId) => sessionStorage.getItem(`fp_pin_${gymId}`) || "";
export const hasPin = (gymId) => Boolean(pinOf(gymId));
export async function login(gymId, pin) {
  await send({ action: "check_pin", gym_id: gymId, pin });
  sessionStorage.setItem(`fp_pin_${gymId}`, pin);
}
export function logout(gymId) {
  sessionStorage.removeItem(`fp_pin_${gymId}`);
  notify();
}

// ---------- Чтение ----------
// В пилоте баланса и тарифа нет: оплата на месте, доступны все залы.
export const balance = () => (IS_PILOT ? null : read(KEYS.balance, START_BALANCE));
export const tariff = () => (IS_PILOT ? "none" : read(KEYS.tariff, "none"));

// Все брони (для подсчёта мест и списка у зала)
export const bookings = () => (IS_PILOT ? pilot.bookings : read(KEYS.bookings, []));

// Брони этого клиента. В пилоте — копии в браузере, статус берём с сервера.
export function myBookings() {
  if (!IS_PILOT) return bookings();
  return read(KEYS.mine, []).map((b) => {
    const server = pilot.bookings.find((x) => x.code === b.code);
    return server ? { ...b, status: server.status } : b;
  });
}

// Визиты с отметкой «Пришёл». В пилоте клиент платит залу на месте всю цену, комиссии нет.
export function markedVisits() {
  if (!IS_PILOT) return read(KEYS.visits, []);
  return pilot.bookings.filter((b) => b.status === "arrived")
    .map((b) => ({ code: b.code, gym_id: b.gym_id, price: b.price, share: b.price, at: b.checked_in_at }));
}

// «Не пришёл» (неявка): бронь ещё «ожидает», а её час уже прошёл. Этот статус не храним, а вычисляем —
// так он верен и в демо, и в пилоте. today и hour — «сегодня» и текущий час в Бишкеке, как их видит страница.
// Деньги за неявку клиенту не возвращаются, зал получает свою долю как за визит (docs/SPEC.md §2.1).
export function statusOf(b, today, hour) {
  const hourIsOver = b.date < today || (b.date === today && b.hour < hour);
  return b.status === "pending" && hourIsOver ? "no_show" : b.status;
}

// Любая отмена, даже поздняя, освобождает место: такие брони не считаем в квоте и в графике зала
export const isCancelled = (b) => b.status === "cancelled" || b.status === "late_cancel";

export const peopleNow = (gymId) => (IS_PILOT ? pilot.live[gymId] : read(KEYS.people, {})[gymId]) || null;

// Настройки зала: значения из gyms.json, поверх — то, что администратор сохранил.
// В пилоте — то, что сейчас в листе settings.
export function gymSettings(gym) {
  const saved = IS_PILOT ? pilot.settings.find((g) => g.id === gym.id) || {} : read(KEYS.settings, {})[gym.id] || {};
  return {
    price_min: saved.price_min ?? gym.price_min,
    price_max: saved.price_max ?? gym.price_max,
    max_our_per_hour: saved.max_our_per_hour ?? gym.max_our_per_hour,
    closed_hours: saved.closed_hours ?? gym.closed_hours ?? [],
  };
}

// ---------- Действия клиента ----------
export async function topUp(amount) {
  save(KEYS.balance, balance() + amount);
  notify();
}

export async function chooseTariff(id, credit) {
  save(KEYS.tariff, id);
  save(KEYS.balance, balance() + credit);
  notify();
}

// Бронь: в демо деньги списываются сразу, при отмене возвращаются. В пилоте — оплата на месте.
export async function book(booking) {
  const b = { ...booking, status: "pending", created_at: new Date().toISOString() };
  if (IS_PILOT) {
    await send({ action: "book", ...booking });
    save(KEYS.mine, [...read(KEYS.mine, []), b]);
    notify();
    return;
  }
  save(KEYS.balance, balance() - booking.price);
  save(KEYS.bookings, [...bookings(), b]);
  notify();
}

// Отмена (§2.1 п.5). minutesLeft — минут до начала часа брони (страница считает по часам Бишкека).
// Демо: за 60 минут и раньше — вернём всю цену («отменена»), позже — половину («поздняя отмена»).
// Пилот: оплата на месте, поэтому отмена без денег — в любое время до начала часа.
// Возвращает { refund, late } или null, если отменить нельзя.
export async function cancel(code, minutesLeft) {
  if (minutesLeft <= 0) return null;
  if (IS_PILOT) {
    await send({ action: "cancel", code });
    return { refund: 0, late: false };
  }
  const list = bookings();
  const b = list.find((x) => x.code === code);
  if (!b || b.status !== "pending") return null;
  const terms = cancelTerms(b.price, minutesLeft);
  b.status = terms.late ? "late_cancel" : "cancelled";
  b.refund = terms.refund;
  b.cancelled_at = new Date().toISOString();
  save(KEYS.bookings, list);
  save(KEYS.balance, balance() + terms.refund);
  notify();
  return terms;
}

// ---------- Действия зала (в пилоте нужен PIN зала) ----------
// «Пришёл»: бронь закрыта, зал получает цена × (1 − комиссия); в пилоте — всю цену на месте.
export async function checkIn(code) {
  if (IS_PILOT) {
    const b = pilot.bookings.find((x) => x.code === code);
    const res = await send({ action: "checkin", code, gym_id: b.gym_id, pin: pinOf(b.gym_id) });
    return { code, gym_id: b.gym_id, price: res.price, share: res.price, at: new Date().toISOString() };
  }
  const list = bookings();
  const b = list.find((x) => x.code === code);
  if (!b || b.status !== "pending") return null;
  b.status = "arrived";
  b.checked_in_at = new Date().toISOString();
  save(KEYS.bookings, list);
  const visit = { code, gym_id: b.gym_id, price: b.price, share: gymShare(b.price), at: b.checked_in_at };
  save(KEYS.visits, [...markedVisits(), visit]);
  notify();
  return visit;
}

export async function setPeopleNow(gymId, n) {
  if (IS_PILOT) {
    await send({ action: "people", gym_id: gymId, pin: pinOf(gymId), n });
    return;
  }
  const all = read(KEYS.people, {});
  all[gymId] = { n, updated_at: new Date().toISOString() };
  save(KEYS.people, all);
  notify();
}

export async function saveGymSettings(gymId, settings) {
  if (IS_PILOT) {
    await send({ action: "settings", gym_id: gymId, pin: pinOf(gymId), ...settings });
    return;
  }
  const all = read(KEYS.settings, {});
  all[gymId] = settings;
  save(KEYS.settings, all);
  notify();
}

// Только демо: в пилоте цены «по умолчанию» — те, что записаны в Таблице
export async function resetGymSettings(gymId) {
  const all = read(KEYS.settings, {});
  delete all[gymId];
  save(KEYS.settings, all);
  notify();
}

// «Сбросить демо»: всё к началу (только этот браузер).
export async function resetDemo() {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  notify();
}
