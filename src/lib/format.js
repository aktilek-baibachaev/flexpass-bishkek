// Форматы и цвета для всех экранов (раньше были в js/ui.js).
import { LOAD_LEVELS } from "./config.js";

export const som = (n) => `${Math.round(n).toLocaleString("ru-RU")} сом`;
export const pct = (L) => `${Math.round(L * 100)}%`;
export const hh = (h) => `${String(h).padStart(2, "0")}:00`;
export const shortDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
export const weekday = (iso) => WEEKDAYS[new Date(`${iso}T12:00:00`).getDay()];

// 1 визит, 2 визита, 5 визитов
export function plural(n, [one, few, many]) {
  const d = n % 10, dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

// Уровень загрузки: green < 40%, yellow 40–75%, red > 75%. Цвет всегда дублируем текстом.
export function loadLevel(L) {
  if (L < LOAD_LEVELS.green) return "green";
  if (L <= LOAD_LEVELS.red) return "yellow";
  return "red";
}
export const LEVEL_WORD = { green: "свободно", yellow: "средне", red: "много людей" };
export const loadText = (L) => `${pct(L)} · ${LEVEL_WORD[loadLevel(L)]}`;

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
