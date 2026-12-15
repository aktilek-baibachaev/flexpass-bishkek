// Страница «Зал» (дашборд): «сейчас в зале N», KPI, прогноз и факт, неделя по часам,
// брони и «Пришёл», цены и места, деньги.
import { HOURS, PRICING, FRESH_MINUTES, CLASS_NAMES, TYPE_NAMES, LATE_CANCEL_REFUND } from "./config.js";
import { gymShare, keptPrice } from "./pricing.js";
import { loadSiteData, bishkekNow } from "./data.js";
import * as store from "./store.js";
import {
  som, pct, hh, shortDate, esc, ring, COLORS, heatmapHtml,
  setupPage, showFatal, chartAvailable, onThemeChange,
} from "./ui.js";

const STATUS = {
  pending: ["ожидает", "yellow"], arrived: ["пришёл", "green"], cancelled: ["отменена", "grey"],
  late_cancel: ["поздняя отмена", "grey"], no_show: ["не пришёл", "red"],
};
// Сколько процентов цены остаётся у сервиса при поздней отмене: 1 − 0.5 = «50%»
const LATE_KEPT = `${Math.round((1 - LATE_CANCEL_REFUND) * 100)}%`;

let site;
let clock = bishkekNow();
let gym;          // выбранный зал
let chart = null;

const $ = (id) => document.getElementById(id);
const gymById = (id) => site.gyms.find((g) => g.id === id);
const timeHM = (iso) => new Date(iso).toLocaleTimeString("ru-RU", { timeZone: "Asia/Bishkek", hour: "2-digit", minute: "2-digit" });
const todayPreds = () => site.forecast.gyms[gym.id][site.today].load_pred;
const predNow = () => (HOURS.includes(clock.hour) ? todayPreds()[HOURS.indexOf(clock.hour)] : 0);
const dayWord = (day) => (day === site.today ? "сегодня" : day === site.tomorrow ? "завтра" : shortDate(day));
const statusOf = (b) => store.statusOf(b, site.today, clock.hour); // с учётом «не пришёл»

// ---------- Выбор зала ----------

function selectGym(id) {
  gym = gymById(id) || site.gyms[0];
  $("gymSelect").value = gym.id;
  history.replaceState(null, "", `#${gym.id}`); // зал запоминается в адресе страницы
  $("gymName").textContent = gym.name;
  $("gymInfo").textContent = `${gym.district} · ${CLASS_NAMES[gym.class]} · ${TYPE_NAMES[gym.type]} · вместимость ${gym.capacity}`
    + (gym.forecast_from ? ` · прогноз AI — по похожему залу «${gym.forecast_from.name}» (синтетические данные)` : "");
  $("codeInput").value = "";
  $("checkinMsg").textContent = "";
  fillSettingsForm();
  renderPin();
  renderAll();
}

// ---------- Пилот: PIN зала ----------
// Без PIN страница только показывает данные. PIN проверяет Таблица, хранится он только в этой вкладке.

function renderPin() {
  if (!store.IS_PILOT) return;
  const box = $("pinBox");
  box.classList.remove("hidden");
  box.innerHTML = store.hasPin(gym.id)
    ? `<div class="row" style="justify-content:space-between;flex-wrap:wrap">
        <span class="ok">PIN введён: можно отмечать визиты, «сейчас в зале» и менять цены.</span>
        <button type="button" class="btn ghost small" id="pinLogout">Выйти</button></div>`
    : `<form id="pinForm" class="row" style="flex-wrap:wrap;align-items:flex-end">
        <label>PIN зала <input id="pinInput" type="password" inputmode="numeric" autocomplete="off" maxlength="12"></label>
        <button class="btn">Войти</button></form>
       <div class="muted small" style="margin-top:8px">Пилот: PIN зала выдаёт команда FlexPass, он хранится только в Google Таблице. Без PIN страница только показывает данные.</div>
       <div id="pinMsg" class="small"></div>`;
}

// Действию зала нужен PIN: если его нет — показываем поле PIN и не продолжаем
function pinRequired() {
  if (!store.IS_PILOT || store.hasPin(gym.id)) return false;
  $("pinBox").scrollIntoView({ behavior: "smooth", block: "center" });
  $("pinInput")?.focus();
  $("pinMsg").innerHTML = `<span class="warn">Сначала введите PIN зала.</span>`;
  return true;
}

// ---------- График на сегодня ----------

function drawChart() {
  const canvas = $("aChart");
  if (!canvas || !chartAvailable(canvas)) return;
  const actual = site.forecast.gyms[gym.id][site.today].load_actual_sofar || [];
  const booked = HOURS.map((h) => store.bookings().filter((b) =>
    b.gym_id === gym.id && b.date === site.today && b.hour === h && !store.isCancelled(b)).length);
  chart?.destroy();
  chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: HOURS.map(String),
      datasets: [
        { type: "line", label: "Прогноз AI, %", data: todayPreds().map((v) => Math.round(v * 100)),
          borderColor: COLORS.accent, borderWidth: 2.5, pointRadius: 0, tension: 0.3, yAxisID: "yLoad", order: 0 },
        // Факт — только за прошедшие часы; в пилоте факта нет (прогноз взят у похожего демо-зала)
        { label: "Факт, %", data: HOURS.map((h, i) => (!store.IS_PILOT && h < clock.hour && actual[i] != null ? Math.round(actual[i] * 100) : null)),
          backgroundColor: COLORS.muted + "99", borderRadius: 4, yAxisID: "yLoad", order: 1 },
        { label: "Брони наших клиентов", data: booked, backgroundColor: COLORS.text, borderRadius: 4, yAxisID: "yBook", order: 2 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false } },
        yLoad: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } },
        yBook: { position: "right", min: 0, suggestedMax: store.gymSettings(gym).max_our_per_hour,
          ticks: { stepSize: 1 }, grid: { drawOnChartArea: false } },
      },
    },
  });
}

// ---------- Неделя: тепловая карта «дни × часы» по прогнозу ----------

function renderHeatmap() {
  const preds = (day) => site.forecast.gyms[gym.id][day].load_pred;
  $("heatmap").innerHTML = heatmapHtml(site.forecast.days, HOURS, preds,
    { closedHours: store.gymSettings(gym).closed_hours, closedText: "закрыт вами" });
}

// ---------- Сейчас в зале ----------

function renderPeople() {
  const p = store.peopleNow(gym.id);
  $("peopleCap").textContent = `из ${gym.capacity} мест`;
  if (!p) {
    $("peopleN").textContent = "—";
    $("peopleRing").innerHTML = ring(predNow(), 76);
    $("peopleInfo").innerHTML = HOURS.includes(clock.hour)
      ? `<span class="muted">Ещё не отмечали — клиенты видят прогноз AI (${pct(predNow())}). Нажмите кнопку, чтобы начать с прогноза.</span>`
      : `<span class="muted">Сейчас зал закрыт (работает 07:00–22:00).</span>`;
    return;
  }
  const minutes = Math.max(0, Math.floor((clock.now - new Date(p.updated_at)) / 60000)); // как в pricing.js
  const fresh = minutes <= FRESH_MINUTES;
  $("peopleN").textContent = p.n;
  $("peopleRing").innerHTML = ring(p.n / gym.capacity, 76);
  $("peopleInfo").innerHTML = `<span class="muted">обновлено ${minutes} мин назад (в ${timeHM(p.updated_at)})</span><br>` +
    (fresh
      ? `<span class="ok">Клиенты видят эти данные и цену по ним.</span>`
      : `<span class="warn">Больше ${FRESH_MINUTES} минут — у клиентов снова прогноз AI. Обновите число.</span>`);
}

async function changePeople(delta) {
  if (pinRequired()) return;
  const p = store.peopleNow(gym.id);
  const start = p ? p.n : Math.round(predNow() * gym.capacity); // первый раз — от прогноза
  try {
    await store.setPeopleNow(gym.id, Math.max(0, Math.min(gym.capacity, start + delta)));
  } catch (err) {
    $("peopleInfo").innerHTML = `<span class="warn">${esc(err.message)}</span>`;
  }
}

// ---------- Брони и «Пришёл» ----------

function renderBookings() {
  const list = store.bookings()
    .filter((b) => b.gym_id === gym.id && (b.date === site.today || b.date === site.tomorrow))
    .sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);
  $("bookingList").innerHTML = list.length
    ? list.map((b) => {
      const status = statusOf(b);
      const [label, color] = STATUS[status];
      return `<div class="booking-row">
        <b>${b.code}</b><span>${dayWord(b.date)} ${hh(b.hour)}</span><span>${som(b.price)}</span>
        <span><span class="badge ${color}">${label}</span></span>
        ${status === "pending" ? `<button class="btn small" data-checkin="${b.code}">Пришёл</button>` : "<span></span>"}
      </div>`;
    }).join("")
    : `<p class="muted small">Броней на сегодня и завтра пока нет.</p>`;

  const today = store.bookings().filter((b) => b.gym_id === gym.id && b.date === site.today && !store.isCancelled(b));
  $("kpiBookings").textContent = today.length;
  const count = (s) => today.filter((b) => statusOf(b) === s).length;
  $("kpiBookingsSub").textContent = `пришли: ${count("arrived")}, ждём: ${count("pending")}` + (count("no_show") ? `, не пришли: ${count("no_show")}` : "");
}

// «fp-7kq2», «7KQ2» или вся строка из QR → «FP-7KQ2»
function normalizeCode(raw) {
  const c = raw.trim().toUpperCase().split("|")[0].replace(/^FP-?/, "");
  return `FP-${c}`;
}

async function checkIn(rawCode) {
  const code = normalizeCode(rawCode);
  const msg = (text, cls) => { $("checkinMsg").innerHTML = `<span class="${cls}">${text}</span>`; };
  if (pinRequired()) return;
  let b = store.bookings().find((x) => x.code === code);
  if (!b && store.IS_PILOT) { // бронь могли сделать меньше 30 секунд назад — перечитываем Таблицу
    await store.refresh();
    b = store.bookings().find((x) => x.code === code);
  }
  if (!b) return msg(`Бронь ${esc(code)} не найдена.`, "warn");
  if (b.gym_id !== gym.id) return msg(`Бронь ${code} — в другой зал (${esc(gymById(b.gym_id).name)}).`, "warn");
  if (b.status === "arrived") return msg(`${code} уже отмечен.`, "warn");
  if (store.isCancelled(b)) return msg(`${code} отменена клиентом${b.status === "late_cancel" ? " (поздняя отмена)" : ""}.`, "warn");
  if (statusOf(b) === "no_show") return msg(`${code}: час брони уже прошёл — это неявка («не пришёл»).`, "warn");
  let visit;
  try {
    visit = await store.checkIn(code);
  } catch (err) {
    return msg(esc(err.message), "warn");
  }
  $("codeInput").value = "";
  if (store.IS_PILOT) return msg(`${code}: клиент пришёл. Возьмите оплату на месте: ${som(visit.price)} (цена брони).`, "ok");
  // Зал получает цену из брони (она зафиксирована в момент брони), минус комиссия
  msg(`${code}: клиент пришёл. Вы получаете ${som(visit.share)} (цена брони ${som(visit.price)} минус комиссия ${PRICING.commission * 100}%).`, "ok");
}

// ---------- Деньги ----------

// Неявки и поздние отмены (§2.1 п.5): у сервиса остаётся вся цена (неявка) или её часть (поздняя отмена),
// и она делится как за визит. В пилоте оплата на месте — без денег.
function keptVisits() {
  if (store.IS_PILOT) return [];
  return store.bookings().filter((b) => b.gym_id === gym.id)
    .map((b) => ({ b, status: statusOf(b) }))
    .filter((x) => x.status === "no_show" || x.status === "late_cancel")
    .map(({ b, status }) => {
      const kept = keptPrice(b.price, status, b.refund);
      return { code: b.code, price: kept, share: gymShare(kept), date: b.date, status };
    });
}

// «, из них неявки: 1, поздние отмены: 1»
function extraText(list) {
  const n = (s) => list.filter((v) => v.status === s).length;
  const parts = [n("no_show") && `неявки: ${n("no_show")}`, n("late_cancel") && `поздние отмены: ${n("late_cancel")}`].filter(Boolean);
  return parts.length ? `, из них ${parts.join(", ")}` : "";
}

function renderMoney() {
  const marked = store.markedVisits().filter((v) => v.gym_id === gym.id)
    .map((v) => ({ ...v, date: bishkekNow(new Date(v.at)).date }));
  const visits = [...marked, ...keptVisits()];
  const today = visits.filter((v) => v.date === clock.date);
  const month = visits.filter((v) => v.date.slice(0, 7) === clock.date.slice(0, 7));
  const sum = (list, key) => list.reduce((s, v) => s + v[key], 0);
  $("kpiToday").textContent = som(sum(today, "share"));
  $("kpiTodaySub").textContent = `визитов: ${today.length}${extraText(today)}`;
  $("kpiMonth").textContent = som(sum(month, "share"));
  $("kpiMonthSub").textContent = `визитов: ${month.length}${extraText(month)}`;
  if (store.IS_PILOT) {
    $("kpiMonthSub").textContent += " · в пилоте — с сегодняшнего дня";
    $("money").innerHTML = `
      <div class="money-line"><span>Клиенты заплатили вам на месте</span><b class="ok">${som(sum(month, "price"))}</b></div>
      <p class="muted small" style="margin-top:12px">Пилот: клиент платит залу напрямую по цене брони, мы деньги не принимаем и комиссию не берём.
        После пилота — оплата через сервис и комиссия ${PRICING.commission * 100}%.</p>`;
    return;
  }
  $("money").innerHTML = `
    <div class="money-line"><span class="muted">Клиенты заплатили за месяц</span><b>${som(sum(month, "price"))}</b></div>
    <div class="money-line"><span class="muted">Комиссия сервиса ${PRICING.commission * 100}%</span><b>${som(sum(month, "price") - sum(month, "share"))}</b></div>
    <div class="money-line"><span>Вы получили за месяц</span><b class="ok">${som(sum(month, "share"))}</b></div>
    <p class="muted small" style="margin-top:12px">Комиссию видит только зал, клиент видит итоговую цену. Цена визита фиксируется в момент брони.
      Неявка («не пришёл») считается как визит: место было занято под клиента.
      Поздняя отмена — в расчёт идёт удержанная часть цены брони (${LATE_KEPT}).</p>`;
}

// ---------- Выплаты: раз в неделю по отчёту ----------

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const mondayOf = (iso) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

// Визиты наших клиентов за неделю (пн–вс), в которую входит «сегодня»: «пришёл», «не пришёл», «поздняя отмена».
// price — цена брони, kept — сколько из неё идёт в расчёт (у поздней отмены — удержанная часть).
const PAYOUT_STATUSES = ["arrived", "no_show", "late_cancel"];
function payoutWeek() {
  const from = mondayOf(site.today);
  const to = addDays(from, 6);
  const rows = store.bookings()
    .filter((b) => b.gym_id === gym.id && b.date >= from && b.date <= to)
    .map((b) => ({ b, status: statusOf(b) }))
    .filter((x) => PAYOUT_STATUSES.includes(x.status))
    .sort((x, y) => x.b.date.localeCompare(y.b.date) || x.b.hour - y.b.hour)
    .map(({ b, status }) => {
      const kept = keptPrice(b.price, status, b.refund);
      return {
        code: b.code, date: b.date, hour: b.hour, price: b.price, kept, key: status, status: STATUS[status][0],
        share: gymShare(kept), fee: kept - gymShare(kept),
      };
    });
  const total = (key) => rows.reduce((s, r) => s + r[key], 0);
  return { from, to, rows, price: total("price"), kept: total("kept"), share: total("share"), fee: total("fee") };
}

function renderPayouts() {
  if (store.IS_PILOT) return; // в пилоте клиент платит залу на месте, выплат от нас нет
  const w = payoutWeek();
  const n = (key) => w.rows.filter((r) => r.key === key).length;
  const extra = [n("no_show") && `не пришли: ${n("no_show")}`, n("late_cancel") && `поздние отмены: ${n("late_cancel")}`].filter(Boolean);
  $("payoutPeriod").textContent = `Неделя ${shortDate(w.from)}–${shortDate(w.to)} · выплата залу ${shortDate(addDays(w.to, 1))}`;
  const table = w.rows.length
    ? `<div class="table-wrap"><table class="metrics compact">
        <thead><tr><th>Код</th><th>Дата</th><th>Час</th><th>Сумма</th><th>Статус</th><th>Залу</th></tr></thead>
        <tbody>${w.rows.map((r) => `<tr><td>${r.code}</td><td>${shortDate(r.date)}</td><td>${hh(r.hour)}</td>
          <td>${som(r.kept)}</td><td>${r.status}</td><td>${som(r.share)}</td></tr>`).join("")}</tbody>
      </table></div>
      ${n("late_cancel") ? `<p class="muted small" style="margin-top:8px">Поздняя отмена: в сумму идёт удержанная часть цены брони (${LATE_KEPT}).</p>` : ""}`
    : `<p class="muted small">За эту неделю визитов пока нет: в отчёт попадают брони со статусом «пришёл», «не пришёл» и «поздняя отмена».</p>`;
  $("payouts").innerHTML = `${table}
    <div class="money-line"><span class="muted">Клиенты заплатили, визитов: ${w.rows.length}${extra.length ? ` (${extra.join(", ")})` : ""}</span><b>${som(w.kept)}</b></div>
    <div class="money-line"><span class="muted">Комиссия сервиса ${PRICING.commission * 100}%</span><b>${som(w.fee)}</b></div>
    <div class="money-line"><span>К выплате залу</span><b class="ok">${som(w.share)}</b></div>`;
  $("csvBtn").disabled = !w.rows.length;
}

// Отчёт в CSV: разделитель «;» и BOM в начале — так Excel с русскими настройками откроет файл без кракозябр
function downloadCsv() {
  const w = payoutWeek();
  const lines = [
    ["код", "дата", "час", "цена брони", "статус", "в расчёт", "залу", "комиссия"],
    ...w.rows.map((r) => [r.code, r.date, hh(r.hour), r.price, r.status, r.kept, r.share, r.fee]),
    ["итого", "", "", w.price, "", w.kept, w.share, w.fee],
  ];
  const csv = "\uFEFF" + lines.map((line) => line.join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `flexpass-vyplaty-${gym.id}-${w.from}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ---------- Цены и места ----------

function fillSettingsForm() {
  const s = store.gymSettings(gym);
  $("sMin").value = s.price_min;
  $("sMax").value = s.price_max;
  $("sQuota").value = s.max_our_per_hour;
  $("sHours").innerHTML = HOURS.map((h) =>
    `<label class="hour-check"><input type="checkbox" value="${h}" ${s.closed_hours.includes(h) ? "checked" : ""}>${hh(h)}</label>`).join("");
  $("sMsg").textContent = "";
  updateShareHint();
}

function readSettingsForm() {
  return {
    price_min: Number($("sMin").value),
    price_max: Number($("sMax").value),
    max_our_per_hour: Number($("sQuota").value),
    closed_hours: [...$("sHours").querySelectorAll("input:checked")].map((x) => Number(x.value)),
  };
}

function validate(s) {
  if (!(s.price_min > 0)) return "Минимальная цена должна быть больше 0.";
  if (!(s.price_max >= s.price_min)) return "Максимальная цена не может быть меньше минимальной.";
  if (!Number.isInteger(s.max_our_per_hour) || s.max_our_per_hour < 0) return "Мест в час — целое число, 0 или больше.";
  return null;
}

function updateShareHint() {
  const s = readSettingsForm();
  if (store.IS_PILOT && !validate(s)) {
    $("sShare").innerHTML = `Клиент платит вам на месте от <b>${som(s.price_min)}</b> до <b>${som(s.price_max)}</b> <span class="muted">(в пилоте без комиссии)</span>`;
    return;
  }
  $("sShare").innerHTML = validate(s)
    ? ""
    : `Вы получите от <b>${som(gymShare(s.price_min))}</b> до <b>${som(gymShare(s.price_max))}</b> за визит
       <span class="muted">(комиссия сервиса ${PRICING.commission * 100}%)</span>`;
}

async function saveSettings() {
  const s = readSettingsForm();
  const error = validate(s);
  updateShareHint();
  if (error) {
    $("sMsg").innerHTML = `<span class="warn">${error} Не сохранено.</span>`;
    return;
  }
  if (pinRequired()) return;
  try {
    await store.saveGymSettings(gym.id, s);
  } catch (err) {
    $("sMsg").innerHTML = `<span class="warn">${esc(err.message)} Не сохранено.</span>`;
    return;
  }
  $("sMsg").innerHTML = `<span class="ok">Сохранено — цены у клиентов уже пересчитаны.</span>`;
}

// ---------- Всё вместе ----------

function renderAll() {
  clock = bishkekNow();
  drawChart();
  renderPeople();
  renderBookings();
  renderMoney();
  renderPayouts();
  renderHeatmap();
}

function bindEvents() {
  $("gymSelect").addEventListener("change", (e) => selectGym(e.target.value));
  window.addEventListener("hashchange", () => selectGym(location.hash.slice(1))); // admin.html#g3
  document.querySelectorAll("[data-delta]").forEach((b) =>
    b.addEventListener("click", () => changePeople(Number(b.dataset.delta))));
  // Меню разделов: прокрутка к разделу (не через #, потому что # в адресе — это выбранный зал)
  document.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-goto]").forEach((x) => x.classList.toggle("active", x === b));
    $(b.dataset.goto).scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  $("checkinForm").addEventListener("submit", (e) => { e.preventDefault(); checkIn($("codeInput").value); });
  $("bookingList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-checkin]");
    if (b) checkIn(b.dataset.checkin);
  });
  // Сохраняем по «change» (после ввода числа), а подсказку обновляем на каждую цифру
  $("settingsForm").addEventListener("change", saveSettings);
  $("settingsForm").addEventListener("input", updateShareHint);
  $("pinBox").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await store.login(gym.id, $("pinInput").value.trim());
      renderPin();
    } catch (err) {
      $("pinMsg").innerHTML = `<span class="warn">${esc(err.message)}</span>`;
    }
  });
  $("pinBox").addEventListener("click", (e) => {
    if (e.target.id === "pinLogout") { store.logout(gym.id); renderPin(); }
  });
  $("sReset").addEventListener("click", async () => {
    await store.resetGymSettings(gym.id);
    fillSettingsForm();
    $("sMsg").innerHTML = `<span class="ok">Вернули цены по умолчанию.</span>`;
  });
}

async function init() {
  try {
    site = await loadSiteData();
  } catch (err) {
    showFatal(err);
    return;
  }
  setupPage(site.forecast.source, site.isDemoDay, site.today);
  $("sReset").hidden = store.IS_PILOT;        // в пилоте цены по умолчанию — те, что в Таблице
  $("factLegend").hidden = store.IS_PILOT;    // факта посещений в пилоте пока нет
  $("secPayouts").hidden = store.IS_PILOT;    // в пилоте клиент платит залу на месте — выплат от нас нет
  $("navPayouts").hidden = store.IS_PILOT;
  $("csvBtn").addEventListener("click", downloadCsv);
  $("gymSelect").innerHTML = site.gyms.map((g) => `<option value="${g.id}">${esc(g.name)} · ${esc(g.district)}</option>`).join("");
  bindEvents();
  selectGym(location.hash.slice(1));
  store.onChange(renderAll);         // брони и «сейчас в зале» из других вкладок
  onThemeChange(renderAll);          // новая тема — перерисовать график
  setInterval(renderAll, 30 * 1000);
}

init();
