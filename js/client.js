// Страница «Клиент»: залы и цены сейчас, график по часам, бронь с QR, мои визиты, тарифы.
// Раскладка как в мобильном банке: вкладки «Залы», «Визиты», «Профиль» — части этой страницы (#gyms, #visits, #profile),
// «Карта» — отдельная страница map.html.
import {
  HOURS, DAY_HOURS, HINT, TARIFFS, TOP_UP, ROLLOVER_NOTE,
  CANCEL_FREE_MINUTES, LATE_CANCEL_REFUND, NO_SHOW_REFUND,
  CLASS_NAMES, TYPE_NAMES, TYPE_FILTER,
} from "./config.js";
import { visitPrice, closeReason, isAlmostFull, currentLoad, cancelTerms } from "./pricing.js";
import { loadSiteData, bishkekNow } from "./data.js";
import * as store from "./store.js";
import {
  som, pct, hh, shortDate, weekday, esc, loadLevel, loadText, ring, COLORS, heatmapHtml,
  setupPage, showFatal, chartAvailable, onThemeChange,
} from "./ui.js";

const QR_LIB = "https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm";
const REASON_TEXT = { full: "мест нет", gym: "зал закрыл час", quota: "наши места кончились", past: "прошло" };
const STATUS = {
  pending: ["ожидает", "yellow"], arrived: ["пришёл", "green"], cancelled: ["отменена", "grey"],
  late_cancel: ["поздняя отмена", "grey"], no_show: ["не пришёл", "red"],
};

// Правило отмены (§2.1 п.5) — текст собираем из чисел в config.js, чтобы он не разошёлся с расчётом
const pctOf = (x) => `${Math.round(x * 100)}%`;
const FREE_TEXT = CANCEL_FREE_MINUTES === 60 ? "1 час" : `${CANCEL_FREE_MINUTES} мин`;
const CANCEL_RULE = `Отмена за ${FREE_TEXT} до начала и раньше — вернём 100% на баланс. Позже, но до начала часа — ${pctOf(LATE_CANCEL_REFUND)}, остальное получат зал и сервис. Не пришли и не отменили — ${NO_SHOW_REFUND ? `вернём ${pctOf(NO_SHOW_REFUND)}` : "деньги не вернутся"}: зал держал для вас место.`;
const PILOT_CANCEL_RULE = "Отменить можно в любое время до начала часа. Оплата залу на месте по цене брони.";

let site;                 // { gyms, forecast, today, tomorrow, isDemoDay }
let clock = bishkekNow(); // дата и час в Бишкеке
const modal = { gymId: null, day: null, hour: null, shownPrice: null, chart: null };
const filters = { district: "", class: "", type: "", sort: "cheap" };

const $ = (id) => document.getElementById(id);
const gymById = (id) => site.gyms.find((g) => g.id === id);
const isOpenNow = () => HOURS.includes(clock.hour);
const dayWord = (day) => (day === site.today ? "сегодня" : day === site.tomorrow ? "завтра" : weekday(day)); // «Пн» — рядом всегда дата
// 1 визит, 2 визита, 5 визитов
function plural(n, [one, few, many]) {
  const d = n % 10, dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

// ---------- Вкладки: Залы, Визиты, Профиль ----------

const VIEWS = ["gyms", "visits", "profile", "stats"];
const currentView = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "gyms");

// Показать блоки вкладки: у каждого блока в data-views перечислены вкладки, где он виден
function showView() {
  const view = currentView();
  document.querySelectorAll("[data-views]").forEach((el) => {
    const demoOnlyInPilot = store.IS_PILOT && "demoOnly" in el.dataset; // тарифов в пилоте нет
    el.hidden = !el.dataset.views.split(" ").includes(view) || demoOnlyInPilot;
  });
  document.querySelectorAll(".app-tabs [data-tab]").forEach((a) => {
    const on = a.dataset.tab === view;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}

// ---------- Один час зала: загрузка, цена, открыта ли продажа ----------

function bookedCount(gymId, day, hour) {
  return store.bookings().filter((b) => b.gym_id === gymId && b.date === day && b.hour === hour && !store.isCancelled(b)).length;
}

function slot(gym, day, hour) {
  const settings = store.gymSettings(gym);
  const preds = site.forecast.gyms[gym.id][day].load_pred;
  const isToday = day === site.today;
  // Будущие часы — прогноз; текущий — «сейчас в зале» от администратора, если свежее 60 минут
  let load = { L: preds[HOURS.indexOf(hour)], source: "ai", minutesAgo: null };
  if (isToday && hour === clock.hour) load = currentLoad(gym, hour, preds, store.peopleNow(gym.id), clock.now);
  const past = isToday && hour < clock.hour;
  const reason = past ? "past" : closeReason(load.L, hour, settings, bookedCount(gym.id, day, hour));
  return {
    gym, day, hour, ...load,
    price: visitPrice(gym, load.L, settings),
    reason, open: reason === null, almostFull: isAlmostFull(load.L),
  };
}

// Часы, которые ещё можно купить: сегодня с текущего часа, потом завтра
function upcomingSlots(gym) {
  const list = HOURS.filter((h) => h >= clock.hour).map((h) => slot(gym, site.today, h));
  if (site.tomorrow) list.push(...HOURS.map((h) => slot(gym, site.tomorrow, h)));
  return list;
}

// Подсказка «Дешевле в 14:00 — 210 сом»: самый дешёвый час в ближайшие 6 часов, если дешевле на 10%+
function cheaperSoon(gym, now) {
  let best = null;
  for (let h = clock.hour + 1; h <= clock.hour + HINT.hoursAhead; h++) {
    if (!HOURS.includes(h)) break;
    const s = slot(gym, site.today, h);
    if (s.open && (!best || s.price < best.price)) best = s;
  }
  return best && best.price <= now.price * (1 - HINT.minSaving) ? best : null;
}

// ---------- Шапка с балансом ----------

function renderWallet() {
  if (store.IS_PILOT) {
    $("balanceLabel").textContent = "Пилот FlexPass";
    $("balance").textContent = "Оплата на месте";
    $("tariffName").textContent = "Все залы пилота";
    $("helloNote").textContent = "Пилот: бронь через сайт, платите залу на месте по цене брони. Цена зависит от загрузки зала и фиксируется в момент брони.";
    return;
  }
  const tariff = TARIFFS.find((t) => t.id === store.tariff());
  $("balance").textContent = som(store.balance());
  $("tariffName").textContent = `Тариф: ${tariff.name}`;
  // «≈ N визитов днём»: баланс делим на среднюю цену 11–17 в залах тарифа
  const n = Math.floor(store.balance() / avgDayPrice(tariff.classes));
  $("visitsLeft").textContent = Number.isFinite(n) ? `≈ ${n} ${plural(n, ["визит", "визита", "визитов"])} днём` : "";
}

// ---------- Фильтры-пилюли ----------

function filterRows() {
  const districts = [...new Set(site.gyms.map((g) => g.district))].sort();
  return [
    { key: "district", label: "Район", options: [["", "Все"], ...districts.map((d) => [d, d])] },
    { key: "class", label: "Класс", options: [["", "Все"], ...Object.entries(CLASS_NAMES)] },
    { key: "type", label: "Вид", options: [["", "Все"], ...Object.keys(TYPE_FILTER).map((t) => [t, TYPE_NAMES[t]])] },
    { key: "sort", label: "Сначала", options: [["cheap", "Дешевле сейчас"], ["empty", "Меньше людей"]] },
  ];
}

function renderFilters() {
  $("filters").innerHTML = filterRows().map((row) => `<div class="filter-row" role="group" aria-label="${row.label}">
      <span class="filter-label">${row.label}</span>
      ${row.options.map(([value, text]) => `<button class="pill ${filters[row.key] === value ? "active" : ""}"
        data-fkey="${row.key}" data-fval="${esc(value)}" aria-pressed="${filters[row.key] === value}">${esc(text)}</button>`).join("")}
    </div>`).join("");
}

// ---------- Список залов ----------

function sortKey(gym, mode) {
  const s = isOpenNow() ? slot(gym, site.today, clock.hour) : upcomingSlots(gym).find((x) => x.open);
  if (!s) return Infinity;
  if (mode === "cheap") return s.open ? s.price : Infinity;
  return s.L;
}

// Залы под выбранные фильтры (без учёта тарифа)
function filteredGyms() {
  const { district: d, class: c, type: t } = filters;
  return site.gyms.filter((g) => (!d || g.district === d) && (!c || g.class === c) && (!t || TYPE_FILTER[t].includes(g.type)));
}

function renderList() {
  const list = filteredGyms()
    .map((g) => ({ g, key: sortKey(g, filters.sort) }))
    .sort((a, b) => (a.key === b.key ? 0 : a.key - b.key));
  $("gymList").innerHTML = list.length
    ? list.map((x) => gymCard(x.g)).join("")
    : `<p class="muted">Под такие фильтры залов нет.</p>`;
}

function gymCard(gym) {
  const s = store.gymSettings(gym);
  const ups = upcomingSlots(gym);
  const nextOpen = ups.find((x) => x.open && !(x.day === site.today && x.hour === clock.hour));
  const nextText = nextOpen ? `${nextOpen.day === site.today ? "" : "завтра "}${hh(nextOpen.hour)}` : "";
  let ringHtml, src, body;
  if (isOpenNow()) {
    const now = slot(gym, site.today, clock.hour);
    ringHtml = ring(now.L);
    src = now.source === "gym" ? `данные зала, ${now.minutesAgo} мин назад` : "прогноз AI";
    body = `<div class="load-line lvl-text ${loadLevel(now.L)}">Сейчас ${loadText(now.L)}</div>`;
    if (now.open) {
      body += `<div><div class="price-now">${som(now.price)}</div>
        <div class="muted small">цена сейчас · в этом зале ${s.price_min}–${s.price_max} сом</div></div>
        <div class="row" style="flex-wrap:wrap">${now.almostFull ? '<span class="badge red">мест мало</span>' : ""}`;
      const hint = cheaperSoon(gym, now);
      body += hint ? `<span class="pill lime tiny">Дешевле в ${hh(hint.hour)} — ${som(hint.price)}</span>` : "";
      body += "</div>";
    } else {
      body += `<div class="price-closed">Мест нет${nextOpen ? `, ближайшее свободное время — ${nextText}` : ""}</div>
        <div class="muted small">в этом зале ${s.price_min}–${s.price_max} сом</div>`;
    }
  } else {
    // Ночью зал закрыт: показываем ближайший час, который можно купить
    const next = nextOpen || ups[0];
    ringHtml = ring(next ? next.L : 0);
    src = next ? `прогноз AI на ${hh(next.hour)}` : "прогноз AI";
    body = `<div class="load-line muted">Сейчас закрыто · работает 07:00–22:00</div>`;
    if (nextOpen) {
      body += `<div><div class="price-now soon">${som(nextOpen.price)}</div>
        <div class="muted small">${dayWord(nextOpen.day)} в ${hh(nextOpen.hour)} · в этом зале ${s.price_min}–${s.price_max} сом</div></div>`;
    }
  }
  return `<article class="card gym-card">
    <div class="gym-top">
      <div>
        <h3>${esc(gym.name)}</h3>
        <div class="muted small">${esc(gym.district)} · ${TYPE_NAMES[gym.type]} · ${CLASS_NAMES[gym.class]}</div>
      </div>
      <div class="ring-box">${ringHtml}<div class="src">${src}</div></div>
    </div>
    ${body}
    <button class="btn block" data-open="${gym.id}">Забронировать</button>
  </article>`;
}

// ---------- AI советует (docs/SCALE.md, часть B) ----------

// Часы на ближайшие 24 часа, начиная со следующего часа (успеть доехать), по порядку времени
function next24h(gym) {
  const today = HOURS.filter((h) => h > clock.hour).map((h) => slot(gym, site.today, h));
  const tomorrow = site.tomorrow ? HOURS.filter((h) => h <= clock.hour).map((h) => slot(gym, site.tomorrow, h)) : [];
  return [...today, ...tomorrow];
}

// 3 лучших варианта: у каждого зала (тариф + фильтры клиента) берём лучший час, потом 3 лучших зала.
// Оценка = цена ÷ самая высокая цена среди вариантов + загрузка (0–1). Чем меньше, тем лучше:
// дешевле и меньше людей. При равной оценке — что раньше.
function adviceOptions() {
  const tariff = TARIFFS.find((t) => t.id === store.tariff());
  const gyms = filteredGyms().filter((g) => tariff.classes.includes(g.class));
  const open = gyms.flatMap(next24h).filter((x) => x.open);
  if (!open.length) return [];
  const maxPrice = Math.max(...open.map((x) => x.price));
  const score = (x) => x.price / maxPrice + x.L;
  const best = new Map(); // зал → лучший час
  for (const x of open) {
    if (!best.has(x.gym.id) || score(x) < score(best.get(x.gym.id))) best.set(x.gym.id, x);
  }
  return [...best.values()].sort((a, b) => score(a) - score(b)).slice(0, 3);
}

function renderAdvice() {
  const list = adviceOptions();
  const item = (x) => `<div class="advice-item">
      <div>
        <div class="when">${x.day === site.today ? "Сегодня" : "Завтра"} ${hh(x.hour)} · ${esc(x.gym.name)}</div>
        <div class="small muted">${esc(x.gym.district)} · ${TYPE_NAMES[x.gym.type]}</div>
        <div class="small"><b class="accent">${som(x.price)}</b> · <span class="lvl-text ${loadLevel(x.L)}">${loadText(x.L)}</span></div>
      </div>
      <button class="btn small" data-open="${x.gym.id}" data-open-day="${x.day}" data-open-hour="${x.hour}">Забронировать</button>
    </div>`;
  $("advice").innerHTML = `<div class="section-head"><h2>AI советует</h2><span class="pill lime tiny">прогноз AI</span></div>
    <p class="muted small">Лучший час каждого зала на ближайшие 24 часа: дешевле и меньше людей. Учитываем ваш тариф и фильтры.</p>
    ${list.length ? `<div class="advice-list">${list.map(item).join("")}</div>`
      : `<p class="muted" style="margin-top:12px">Под ваш тариф и фильтры в ближайшие 24 часа свободных часов нет.</p>`}`;
  $("advice").classList.remove("hidden");
}

// ---------- Статистика (docs/SCALE.md, часть F): всё по прогнозу AI ----------

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
// Средняя загрузка всех залов: в этот день и час (i — номер часа в HOURS) и за весь день
const avgLoad = (day, i) => avg(site.gyms.map((g) => site.forecast.gyms[g.id][day].load_pred[i]));
const dayLoad = (day) => avg(HOURS.map((_, i) => avgLoad(day, i)));

// 5 самых свободных окон: окно — 2 часа подряд (как «Лучшие часы недели» у зала), оба можно купить.
// Берём самые свободные, но не больше одного окна на зал и на день — иначе все 5 окажутся «Вс 07:00».
function freeWindows(days) {
  const all = [];
  for (const gym of site.gyms) {
    for (const day of days) {
      for (let i = 0; i + 1 < HOURS.length; i++) {
        const a = slot(gym, day, HOURS[i]), b = slot(gym, day, HOURS[i + 1]);
        if (a.open && b.open) all.push({ ...a, L: (a.L + b.L) / 2 });
      }
    }
  }
  all.sort((x, y) => x.L - y.L);
  const picked = [], usedGyms = new Set(), usedDays = new Set();
  for (const w of all) {
    if (picked.length === 5) break;
    if (usedGyms.has(w.gym.id) || usedDays.has(w.day)) continue;
    picked.push(w);
    usedGyms.add(w.gym.id);
    usedDays.add(w.day);
  }
  return picked;
}

// Строка «подпись — полоска — %»; цвет полоски как у колец загрузки
const barRow = (label, L) => `<div class="bar-row"><span>${label}</span>
    <span class="bar"><i class="${loadLevel(L)}" style="width:${Math.round(L * 100)}%"></i></span><b class="num">${pct(L)}</b></div>`;

function renderStats() {
  const days = site.forecast.days.filter((d) => d >= site.today);
  $("statsNote").textContent = store.IS_PILOT
    ? `Прогноз AI по ${site.gyms.length} залам пилота на ${days.length} дней. Своей истории у залов пилота пока нет — прогноз по похожим демо-залам (синтетические данные).`
    : `Прогноз AI по всем ${site.gyms.length} демо-залам на ${days.length} дней (синтетические данные). Чем меньше число, тем свободнее.`;

  $("statsHeat").innerHTML = heatmapHtml(days, HOURS, (d) => HOURS.map((_, i) => avgLoad(d, i)));

  const canBook = (day) => day === site.today || day === site.tomorrow;
  const windows = freeWindows(days);
  $("statsWindows").innerHTML = windows.length ? windows.map((x) => `<li>
      <span><b>${weekday(x.day)} ${shortDate(x.day)}, ${hh(x.hour)} и ${hh(x.hour + 1)}</b> · ${esc(x.gym.name)}<br>
        <span class="muted small">${esc(x.gym.district)} · от ${som(x.price)} ·</span>
        <span class="lvl-text ${loadLevel(x.L)} small">≈ ${loadText(x.L)}</span></span>
      ${canBook(x.day) ? `<button class="btn ghost small" data-open="${x.gym.id}" data-open-day="${x.day}" data-open-hour="${x.hour}">Выбрать</button>`
        : `<span class="muted small">бронь откроется накануне</span>`}
    </li>`).join("") : `<li class="muted">На этой неделе свободных часов нет.</li>`;

  // Дни — от самого свободного к самому загруженному
  $("statsDays").innerHTML = days.map((d) => ({ d, L: dayLoad(d) })).sort((a, b) => a.L - b.L)
    .map((x) => barRow(`${weekday(x.d)} ${shortDate(x.d)}`, x.L)).join("");

  // Районы — средняя загрузка их залов за неделю
  const districts = new Map();
  for (const g of site.gyms) districts.set(g.district, [...(districts.get(g.district) || []), g]);
  $("statsDistricts").innerHTML = [...districts].map(([name, gyms]) => ({
    name, L: avg(gyms.flatMap((g) => days.flatMap((d) => site.forecast.gyms[g.id][d].load_pred))),
  })).sort((a, b) => a.L - b.L).map((x) => barRow(esc(x.name), x.L)).join("");
}

// ---------- Страница зала (модальное окно) ----------

function openGym(gymId, day = null, hour = null) {
  modal.gymId = gymId;
  modal.day = day || (HOURS.some((h) => h >= clock.hour) || !site.tomorrow ? site.today : site.tomorrow);
  modal.hour = hour;
  $("mError").textContent = "";
  $("gymModal").showModal();
  renderModal();
}

function renderModal() {
  if (!modal.gymId) return;
  const gym = gymById(modal.gymId);
  const s = store.gymSettings(gym);
  $("mTitle").textContent = `${gym.name} · ${gym.district}`;
  $("mSub").textContent = `${CLASS_NAMES[gym.class]} · ${TYPE_NAMES[gym.type]} · ${s.price_min}–${s.price_max} сом · вместимость ${gym.capacity}`
    + (gym.forecast_from ? ` · прогноз AI — по похожему залу «${gym.forecast_from.name}» (синтетические данные)` : "");
  $("mDays").innerHTML = [site.today, site.tomorrow].filter(Boolean).map((d) =>
    `<button class="pill ${d === modal.day ? "active" : ""}" data-day="${d}">${d === site.today ? "Сегодня" : "Завтра"} ${shortDate(d)}</button>`).join("");

  const slots = HOURS.map((h) => slot(gym, modal.day, h));
  drawChart(slots);

  const sel = slots.find((x) => x.hour === modal.hour && x.open);
  if (!sel) modal.hour = null;
  modal.shownPrice = sel ? sel.price : null; // эту цену клиент видит на кнопке
  const visible = slots.filter((x) => x.reason !== "past");
  $("mHours").innerHTML = visible.length
    ? visible.map(hourChip).join("")
    : `<p class="muted">На сегодня часов не осталось — откройте «Завтра».</p>`;
  const btn = $("mBook");
  btn.disabled = !sel;
  btn.textContent = sel ? `Забронировать за ${som(sel.price)}` : "Выберите час";
  renderBestWeek(gym, s.closed_hours);
}

// «Лучшие часы недели»: тепловая карта день × час из прогноза AI и 3 самых свободных окна.
// Окно — 2 часа подряд (например, 21:00 и 22:00); по одному окну на день, чтобы советы были про разные дни.
function bestWindows(gym, days, closed) {
  const best = new Map(); // день → самое свободное окно
  for (const day of days) {
    const preds = site.forecast.gyms[gym.id][day].load_pred;
    for (let i = 0; i < HOURS.length - 1; i++) {
      const [h1, h2] = [HOURS[i], HOURS[i + 1]];
      if (closed.includes(h1) || closed.includes(h2)) continue;
      if (day === site.today && h1 <= clock.hour) continue; // уже прошло или идёт сейчас
      const w = { day, hour: h1, L: (preds[i] + preds[i + 1]) / 2 };
      if (!best.has(day) || w.L < best.get(day).L) best.set(day, w);
    }
  }
  return [...best.values()].sort((a, b) => a.L - b.L).slice(0, 3);
}

function renderBestWeek(gym, closed) {
  const days = site.forecast.days.filter((d) => d >= site.today);
  const windows = bestWindows(gym, days, closed);
  const marked = new Set(windows.flatMap((w) => [`${w.day}|${w.hour}`, `${w.day}|${w.hour + 1}`]));
  const canBook = (day) => day === site.today || day === site.tomorrow;
  const line = (w) => `<li>
      <span><b>${weekday(w.day)} ${shortDate(w.day)}, ${hh(w.hour)} и ${hh(w.hour + 1)}</b>
        · <span class="lvl-text ${loadLevel(w.L)}">≈ ${loadText(w.L)}</span></span>
      ${canBook(w.day) ? `<button class="btn ghost small" data-best-day="${w.day}" data-best-hour="${w.hour}">Выбрать</button>`
        : `<span class="muted small">бронь откроется накануне</span>`}
    </li>`;
  $("mBest").innerHTML = `<div class="section-head" style="margin-top:20px"><h4>Лучшие часы недели</h4><span class="pill lime tiny">прогноз AI</span></div>
    <div class="heatmap-wrap"><div class="heatmap mini">${heatmapHtml(days, HOURS, (d) => site.forecast.gyms[gym.id][d].load_pred, { closedHours: closed, marked })}</div></div>
    <p class="muted small" style="margin-top:6px">Числа — загрузка в % по прогнозу AI. Обведены 3 самых свободных окна, серые — часы, закрытые залом.</p>
    ${windows.length ? `<ol class="best-list">${windows.map(line).join("")}</ol>` : ""}`;
}

function hourChip(x) {
  const cls = ["chip", x.open ? `lvl-${loadLevel(x.L)}` : "off", x.hour === modal.hour ? "selected" : ""].join(" ");
  const label = x.open ? som(x.price) : REASON_TEXT[x.reason];
  return `<button class="${cls}" data-hour="${x.hour}" ${x.open ? "" : "disabled"}>
    <b>${hh(x.hour)}</b><span>${label}</span><span class="lvl">${pct(x.L)}</span></button>`;
}

function drawChart(slots) {
  const canvas = $("mChart");
  if (!canvas || !chartAvailable(canvas)) return;
  const isNow = (x) => x.day === site.today && x.hour === clock.hour;
  const past = (x) => x.reason === "past";
  const barColor = (x) => COLORS[loadLevel(x.L)] + (past(x) ? "40" : ""); // прошедшие — приглушённые
  modal.chart?.destroy();
  modal.chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: slots.map((x) => String(x.hour)),
      datasets: [
        { type: "line", label: "Цена, сом", data: slots.map((x) => x.price), yAxisID: "yPrice", order: 0,
          borderColor: COLORS.accent, borderWidth: 2.5, tension: 0.3, spanGaps: true,
          pointBackgroundColor: slots.map((x) => (past(x) ? COLORS.muted : COLORS.accent)), pointRadius: 3 },
        { label: "Загрузка, %", data: slots.map((x) => Math.round(x.L * 100)), yAxisID: "yLoad", order: 1,
          backgroundColor: slots.map(barColor), borderRadius: 6,
          borderColor: slots.map((x) => (isNow(x) ? COLORS.text : "rgba(0,0,0,0)")), borderWidth: 2 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false } },
        yLoad: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } },
        yPrice: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { callback: (v) => `${v}` } },
      },
      onClick: (_e, els) => {
        const x = els.length && slots[els[0].index];
        if (x && x.open) { modal.hour = x.hour; renderModal(); }
      },
    },
  });
}

// ---------- Бронь ----------

function newCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // без похожих 0/O и 1/I
  const used = new Set(store.bookings().map((b) => b.code));
  let code;
  do {
    code = "FP-" + Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
  } while (used.has(code));
  return code;
}

async function bookSelected() {
  const gym = gymById(modal.gymId);
  const x = slot(gym, modal.day, modal.hour);
  const tariff = TARIFFS.find((t) => t.id === store.tariff());
  const fail = (msg) => { $("mError").textContent = msg; };
  // Проверки (docs/SPEC.md §2.1): тариф, час открыт и квота, баланс
  if (!tariff.classes.includes(gym.class)) {
    return fail(`Тариф «${tariff.name}» не включает залы класса «${CLASS_NAMES[gym.class]}». Смените тариф внизу страницы.`);
  }
  if (!x.open) return fail(`Этот час купить нельзя: ${REASON_TEXT[x.reason]}.`);
  // Цена фиксируется в момент брони. Если она изменилась, пока клиент смотрел, — честно говорим
  if (x.price !== modal.shownPrice) {
    renderModal();
    return fail(`Цена изменилась, пока вы выбирали: теперь ${som(x.price)}. Нажмите «Забронировать» ещё раз.`);
  }
  if (!store.IS_PILOT && store.balance() < x.price) return fail(`Не хватает ${som(x.price - store.balance())}. Нажмите «Пополнить».`);

  const booking = { code: newCode(), gym_id: gym.id, date: modal.day, hour: modal.hour, price: x.price };
  $("mBook").disabled = true; // в пилоте ответ идёт 1–3 секунды: не даём нажать дважды
  try {
    await store.book(booking);
  } catch (err) {
    renderModal();
    return fail(err.message);
  }
  $("gymModal").close();
  showTicket(booking);
}

async function showTicket(b) {
  const gym = gymById(b.gym_id);
  const qrText = `${b.code}|${b.gym_id}|${b.date}|${b.hour}`;
  $("tCode").textContent = b.code;
  $("tInfo").innerHTML = `<div><span class="muted">Зал</span><b>${esc(gym.name)} · ${esc(gym.district)}</b></div>
    <div><span class="muted">Время</span><b>${dayWord(b.date)} ${shortDate(b.date)}, ${hh(b.hour)}–${hh(b.hour + 1)}</b></div>
    <div><span class="muted">Цена</span><b>${som(b.price)} <span class="muted small">${store.IS_PILOT ? "оплата на месте" : "зафиксирована"}</span></b></div>`;
  $("tQrText").textContent = qrText;
  $("ticketModal").showModal();
  try {
    const QRCode = (await import(QR_LIB)).default;
    await QRCode.toCanvas($("tQr"), qrText, { width: 220, margin: 0 });
    $("tQrBox").hidden = false;
  } catch {
    $("tQrBox").hidden = true; // без интернета — только код
  }
}

// ---------- Мои визиты ----------

// Сколько минут до начала часа брони (дни «сегодня» и «завтра» берём из прогноза)
function minutesUntil(b) {
  const dayIndex = b.date === site.today ? 0 : b.date === site.tomorrow ? 1 : b.date < site.today ? -99 : 99;
  return (dayIndex * 24 + b.hour - clock.hour) * 60 - clock.minute;
}

// До какого времени отмена бесплатная: «17:00»
function freeUntil(b) {
  const m = b.hour * 60 - CANCEL_FREE_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// Пометка под бронью в «Мои визиты»: сколько вернётся или вернулось
function visitNote(b, status, left) {
  if (store.IS_PILOT) return "";
  if (status === "pending" && left >= CANCEL_FREE_MINUTES) return `отмена бесплатно до ${freeUntil(b)}`;
  if (status === "pending" && left > 0) {
    return `до начала ${left} мин: при отмене вернётся ${pctOf(LATE_CANCEL_REFUND)} — ${som(cancelTerms(b.price, left).refund)}`;
  }
  if (status === "late_cancel") return `поздняя отмена: вернулось ${som(b.refund)} из ${som(b.price)}`;
  if (status === "cancelled") return `вернулось на баланс ${som(b.refund ?? b.price)}`;
  if (status === "no_show") return "деньги не возвращаются: зал держал место";
  return "";
}

function renderVisits() {
  const list = store.myBookings().slice().reverse();
  if (!list.length) {
    $("visits").innerHTML = `<p class="muted">Пока визитов нет. Выберите зал и час во вкладке «Залы».</p>`;
    return;
  }
  $("visits").innerHTML = list.map((b) => {
    const gym = gymById(b.gym_id);
    const status = store.statusOf(b, site.today, clock.hour);
    const [label, color] = STATUS[status];
    // «Отменить» есть до начала часа брони; сколько вернётся — в пометке и в окне подтверждения
    const left = minutesUntil(b);
    const canCancel = status === "pending" && left > 0;
    const note = visitNote(b, status, left);
    return `<div class="card visit">
      <div><b class="num">${b.code}</b> · ${esc(gym ? gym.name : b.gym_id)}
        <div class="muted small num">${dayWord(b.date)} ${shortDate(b.date)}, ${hh(b.hour)} · ${som(b.price)} (${store.IS_PILOT ? "оплата на месте" : "цена брони"})</div>
        ${note ? `<div class="muted small">${note}</div>` : ""}</div>
      <div class="actions"><span class="badge ${color}">${label}</span>
        ${status === "pending" ? `<button class="btn ghost small" data-qr="${b.code}">QR</button>` : ""}
        ${canCancel ? `<button class="btn ghost small" data-cancel="${b.code}">Отменить</button>` : ""}</div>
    </div>`;
  }).join("");
}

// ---------- Отмена брони: окно подтверждения ----------

const cancelState = { code: null, terms: null }; // какую бронь отменяем и какие условия показали

function openCancel(code) {
  cancelState.code = code;
  renderCancel();
  $("cancelModal").showModal();
}

// Текст окна: сколько вернётся. Пересчитываем при каждом показе — время идёт.
function renderCancel() {
  clock = bishkekNow();
  const b = store.myBookings().find((x) => x.code === cancelState.code);
  const left = b ? minutesUntil(b) : 0;
  const gym = b && gymById(b.gym_id);
  const what = b ? `<b class="num">${b.code}</b> · ${esc(gym ? gym.name : b.gym_id)}, ${dayWord(b.date)} ${hh(b.hour)}` : "";
  const terms = b && b.status === "pending" ? (store.IS_PILOT ? (left > 0 ? { refund: 0, late: false } : null) : cancelTerms(b.price, left)) : null;
  cancelState.terms = terms;
  $("cOk").disabled = !terms;
  if (!terms) {
    $("cText").innerHTML = `${what}<br>Час брони уже начался — отменить нельзя.`;
    $("cNote").textContent = "";
  } else if (store.IS_PILOT) {
    $("cText").innerHTML = `${what}<br>В пилоте оплата на месте, денег мы не списывали — отмена без денег.`;
    $("cNote").textContent = "Место освободится для других клиентов.";
  } else if (terms.late) {
    $("cText").innerHTML = `${what}<br>До начала ${left} мин — это поздняя отмена. Вернётся <b>${som(terms.refund)}</b> из ${som(b.price)} (${pctOf(LATE_CANCEL_REFUND)}).`;
    $("cNote").textContent = `Остальные ${som(b.price - terms.refund)} получат зал и сервис: зал держал для вас место. `
      + `Отменить всё равно выгоднее, чем не прийти: при неявке вернётся ${pctOf(NO_SHOW_REFUND)}.`;
  } else {
    $("cText").innerHTML = `${what}<br>Вернётся <b>${som(terms.refund)}</b> — вся цена брони.`;
    $("cNote").textContent = `Бесплатно: до начала ${FREE_TEXT} или больше.`;
  }
}

async function confirmCancel() {
  const shown = cancelState.terms;
  renderCancel(); // окно могло долго висеть открытым: проверяем условия ещё раз
  const now = cancelState.terms;
  if (!now) return;
  if (!shown || shown.refund !== now.refund) return; // условия поменялись — новый текст уже на экране, пусть нажмёт ещё раз
  const b = store.myBookings().find((x) => x.code === cancelState.code);
  try {
    await store.cancel(b.code, minutesUntil(b));
  } catch (err) {
    $("cNote").textContent = err.message;
    return;
  }
  $("cancelModal").close();
}

// ---------- Тарифы ----------

// Средняя цена днём (11–17) по залам доступных классов — из прогноза на сегодня
function avgDayPrice(classes) {
  const prices = [];
  for (const gym of site.gyms.filter((g) => classes.includes(g.class))) {
    const preds = site.forecast.gyms[gym.id][site.today].load_pred;
    for (const h of DAY_HOURS) {
      const p = visitPrice(gym, preds[HOURS.indexOf(h)], store.gymSettings(gym));
      if (p !== null) prices.push(p);
    }
  }
  return prices.reduce((a, b) => a + b, 0) / prices.length;
}

function renderTariffs() {
  const current = store.tariff();
  $("tariffs").innerHTML = TARIFFS.map((t) => {
    const credit = Math.round(t.pay * (1 + t.bonus));
    const avg = avgDayPrice(t.classes);
    const isCur = t.id === current;
    const head = t.pay
      ? `<div class="t-price">${som(t.pay)}</div><div>на баланс <b>${som(credit)}</b> <span class="badge green">+${Math.round(t.bonus * 100)}%</span></div>`
      : `<div class="t-price">любая сумма</div><div>столько же на баланс</div>`;
    const visits = t.pay ? `Визитов днём: ≈ ${Math.floor(credit / avg)}` : "Платите только за визиты";
    const btnText = isCur ? "Подключён" : t.pay ? "Подключить (демо, без оплаты)" : "Выбрать";
    return `<article class="card tariff ${isCur ? "current" : ""}">
      <div class="row" style="justify-content:space-between"><h3>${t.name}</h3>${isCur ? '<span class="pill active tiny">ваш тариф</span>' : ""}</div>
      ${head}
      <div class="small">Залы: ${t.classes.map((c) => CLASS_NAMES[c]).join(", ")}</div>
      <div class="small">${visits} <span class="muted">(средняя цена 11–17: ${som(avg)})</span></div>
      <div class="muted small">${t.note || ROLLOVER_NOTE}</div>
      <button class="btn ${isCur ? "ghost" : ""}" data-tariff="${t.id}" ${isCur ? "disabled" : ""}>${btnText}</button>
    </article>`;
  }).join("");
}

// ---------- Всё вместе ----------

function renderAll() {
  clock = bishkekNow();
  renderWallet();
  renderAdvice();
  renderList();
  renderVisits();
  renderStats();
  if (!store.IS_PILOT) renderTariffs();
  if ($("gymModal").open) renderModal();
  if ($("cancelModal").open) renderCancel();
}

function bindEvents() {
  $("topUp").addEventListener("click", () => store.topUp(TOP_UP));
  $("mBook").addEventListener("click", bookSelected);
  $("gymModal").addEventListener("close", () => { modal.gymId = null; });
  $("cOk").addEventListener("click", confirmCancel);

  // Один обработчик на все кнопки страницы (их перерисовываем, поэтому слушаем документ)
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset;
    if (d.fkey) { filters[d.fkey] = d.fval; renderFilters(); renderAdvice(); renderList(); }
    else if (d.bestDay) {
      modal.day = d.bestDay; modal.hour = Number(d.bestHour); $("mError").textContent = "";
      renderModal();
      $("mBook").scrollIntoView({ block: "center", behavior: "smooth" });
    }
    else if (d.open) openGym(d.open, d.openDay, d.openHour ? Number(d.openHour) : null);
    else if (d.close) $(d.close).close();
    else if (d.day) { modal.day = d.day; modal.hour = null; $("mError").textContent = ""; renderModal(); }
    else if (d.hour) { modal.hour = Number(d.hour); $("mError").textContent = ""; renderModal(); }
    else if (d.cancel) openCancel(d.cancel);
    else if (d.qr) showTicket(store.myBookings().find((b) => b.code === d.qr));
    else if (d.tariff) {
      const tariff = TARIFFS.find((x) => x.id === d.tariff);
      await store.chooseTariff(tariff.id, Math.round(tariff.pay * (1 + tariff.bonus)));
    }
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
  if (store.IS_PILOT) {
    document.querySelectorAll("[data-demo-only]").forEach((el) => { el.hidden = true; }); // в пилоте нет пополнения и тарифов
  }
  // Правило отмены — до кнопки «Забронировать» и над списком визитов. В пилоте платят залу на месте — без денег.
  $("mRule").textContent = `Цена фиксируется в момент брони. ${store.IS_PILOT ? PILOT_CANCEL_RULE : CANCEL_RULE}`;
  $("visitsNote").textContent = store.IS_PILOT ? PILOT_CANCEL_RULE : CANCEL_RULE;
  showView();
  window.addEventListener("hashchange", () => { showView(); window.scrollTo(0, 0); });
  renderFilters();
  bindEvents();
  renderAll();
  onThemeChange(renderAll);          // новая тема — перерисовать график в окне зала
  store.onChange(renderAll);         // изменения в этой и в других вкладках (страница «Зал»)
  setInterval(renderAll, 30 * 1000); // время идёт: «N мин назад», текущий час
}

init();
