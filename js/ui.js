// Общие мелочи для всех страниц: форматы, цвета и кольцо загрузки, плашка «Демо», «Сбросить демо»,
// переключатель темы и иконки.
import { LOAD_LEVELS } from "./config.js";
import * as store from "./store.js";

export const som = (n) => `${Math.round(n).toLocaleString("ru-RU")} сом`;
export const pct = (L) => `${Math.round(L * 100)}%`;
export const hh = (h) => `${String(h).padStart(2, "0")}:00`;
export const shortDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
export const weekday = (iso) => WEEKDAYS[new Date(`${iso}T12:00:00`).getDay()];

// Защита от HTML в тексте, который вставляем через innerHTML
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Цвета для графиков Chart.js и карты: они рисуют на canvas, куда CSS не доходит.
// Берём их из CSS-переменных в момент рисования — так цвета всегда той темы, что включена сейчас.
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const COLORS = {
  get accent() { return cssVar("--chart-accent"); },
  get text() { return cssVar("--text"); },
  get muted() { return cssVar("--muted"); },
  get border() { return cssVar("--border"); },
  get surface2() { return cssVar("--surface-2"); },
  get bg() { return cssVar("--bg"); },
  get green() { return cssVar("--load-low"); },
  get yellow() { return cssVar("--load-mid"); },
  get red() { return cssVar("--load-high"); },
};

// Страница перерисовывает графики и карту, когда меняется тема (событие из js/theme.js)
export function onThemeChange(cb) {
  window.addEventListener("fp-theme", cb);
}

// Переключатель темы в шапке каждой страницы: «Как в системе», «Светлая», «Тёмная»
function mountThemePicker() {
  const bar = document.querySelector(".topbar");
  if (!bar || !window.fpTheme) return;
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Тема оформления");
  select.innerHTML = [["system", "Как в системе"], ["light", "Светлая"], ["dark", "Тёмная"]]
    .map(([value, text]) => `<option value="${value}">${text}</option>`).join("");
  select.value = window.fpTheme.choice();
  select.addEventListener("change", () => window.fpTheme.set(select.value));
  onThemeChange(() => { select.value = window.fpTheme.choice(); }); // выбор в другой вкладке
  const box = document.createElement("span");
  box.className = "theme-pick";
  box.append(select);
  bar.insertBefore(box, document.getElementById("resetDemo"));
}

// Простые линейные иконки в стиле Lucide (lucide.dev), вставляем в <span data-icon="…">
const ICONS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
  map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
};
export const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

// ES-модуль запускается, когда HTML уже разобран: сразу ставим переключатель темы и иконки
mountThemePicker();
document.querySelectorAll("[data-icon]").forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

// Уровень загрузки: green < 40%, yellow 40–75%, red > 75%. Цвет всегда дублируем текстом.
export function loadLevel(L) {
  if (L < LOAD_LEVELS.green) return "green";
  if (L <= LOAD_LEVELS.red) return "yellow";
  return "red";
}
export const LEVEL_WORD = { green: "свободно", yellow: "средне", red: "много людей" };
export const loadText = (L) => `${pct(L)} · ${LEVEL_WORD[loadLevel(L)]}`;

// Кольцо загрузки (SVG): цвет по уровню, процент в центре
export function ring(L, size = 72) {
  const v = Math.max(0, Math.min(1, L ?? 0));
  const r = 27, c = 2 * Math.PI * r;
  return `<svg class="ring ${loadLevel(v)}" viewBox="0 0 72 72" width="${size}" height="${size}" role="img" aria-label="загрузка ${pct(v)}">
    <circle class="ring-bg" cx="36" cy="36" r="${r}"/>
    <circle class="ring-fg" cx="36" cy="36" r="${r}" stroke-dasharray="${(v * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 36 36)"/>
    <text x="36" y="41" text-anchor="middle">${pct(v)}</text></svg>`;
}

// Тепловая карта «дни × часы» по прогнозу AI: цвет по уровню и число (% загрузки) в клетке.
// predsOf(day) — загрузка на часы hours; closedHours — часы, закрытые залом;
// marked — клетки «день|час», которые обвести (лучшие окна).
export function heatmapHtml(days, hours, predsOf, { closedHours = [], closedText = "час закрыт залом", marked = new Set() } = {}) {
  let html = `<div></div>${hours.map((h) => `<div class="hm-h">${h}</div>`).join("")}`;
  for (const day of days) {
    const preds = predsOf(day);
    html += `<div class="hm-d">${weekday(day)} ${day.slice(8, 10)}</div>`;
    html += hours.map((h, i) => {
      const L = preds[i];
      const closed = closedHours.includes(h);
      const title = `${weekday(day)} ${shortDate(day)}, ${hh(h)}: ${pct(L)}${closed ? ` · ${closedText}` : ""}`;
      const cls = ["hm-c", closed ? "closed" : loadLevel(L), marked.has(`${day}|${h}`) ? "best" : ""].join(" ");
      return `<div class="${cls}" title="${title}">${Math.round(L * 100)}</div>`;
    }).join("");
  }
  return html;
}

// Плашка вверху: откуда данные + кнопка «Сбросить демо».
export function setupPage(source, isDemoDay = false, today = "") {
  const banner = document.getElementById("banner");
  const texts = {
    pilot: "Пилот: залы реальные (с их согласия) · прогноз AI — по похожим демо-залам (синтетические данные) · оплата на месте",
    real: "Данные залов реальные",
    synthetic: "Демо: залы выдуманные, данные синтетические",
  };
  const show = () => {
    if (!banner) return;
    let text = texts[source] || texts.synthetic;
    if (isDemoDay) text += ` · демо-день ${shortDate(today)} (прогноз сделан не на сегодня)`;
    const err = store.IS_PILOT && store.pilotStatus().error;
    banner.textContent = err ? `${text} · ${err}` : text;
    banner.classList.toggle("warn", Boolean(err));
  };
  show();
  if (store.IS_PILOT) store.onChange(show);

  const reset = document.getElementById("resetDemo");
  if (reset && store.IS_PILOT) reset.hidden = true; // в пилоте данные в общей Таблице, сбрасывать нечего
  if (reset && !store.IS_PILOT) {
    reset.addEventListener("click", async () => {
      if (!confirm("Сбросить демо? Баланс, брони и настройки залов вернутся к началу.")) return;
      await store.resetDemo();
      location.reload();
    });
  }
}

// Понятная ошибка вместо пустой страницы (например, сайт открыли как файл, без сервера).
export function showFatal(err) {
  const main = document.querySelector("main");
  const hint = store.IS_PILOT
    ? "Пилотный режим: проверьте интернет и адрес Apps Script в <code>js/config.js</code> (PILOT_API_URL), потом обновите страницу."
    : "Откройте сайт через сервер: в папке app выполните <code>python -m http.server 8000</code> и зайдите на <code>http://localhost:8000</code>.";
  main.innerHTML = `<div class="card error-box"><b>Не удалось загрузить данные.</b><br>${esc(err.message)}<br>${hint}</div>`;
  console.warn(err);
}

// Chart.js грузится с CDN. Если интернета нет — сайт работает, просто без графика.
export function chartAvailable(canvas) {
  if (window.Chart) {
    applyChartTheme();
    return true;
  }
  canvas.replaceWith(Object.assign(document.createElement("p"), {
    className: "muted", textContent: "График не загрузился (нет доступа к cdn.jsdelivr.net).",
  }));
  return false;
}

// Тема для всех графиков: прозрачный фон, сетка --border, подписи --muted, шрифт Manrope.
// Ставим перед каждым рисованием: после смены темы графики создаются заново уже с новыми цветами.
let fontHooked = false;
function applyChartTheme() {
  const d = window.Chart.defaults;
  d.color = COLORS.muted;
  d.borderColor = COLORS.border;
  d.font.family = "Manrope, system-ui, sans-serif";
  d.font.size = 12;
  d.plugins.tooltip.backgroundColor = COLORS.surface2;
  d.plugins.tooltip.borderColor = COLORS.border;
  d.plugins.tooltip.borderWidth = 1;
  d.plugins.tooltip.titleColor = COLORS.text;
  d.plugins.tooltip.bodyColor = COLORS.text;
  // Шрифт с CDN может прийти позже графика — тогда перерисуем
  if (fontHooked) return;
  fontHooked = true;
  document.fonts?.ready.then(() => Object.values(window.Chart.instances).forEach((c) => c.update("none")));
}
