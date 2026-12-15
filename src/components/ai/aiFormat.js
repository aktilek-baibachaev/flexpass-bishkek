// Форматы и подписи только для страницы «AI» (раньше были в js/ai.js).
import { shortDate } from "../../lib/format.js";

// Признаки модели по-русски. Короткие, чтобы помещались на телефоне;
// «в тот же час» — в подписи под графиком.
export const FEATURE_RU = {
  hour: "час", day_of_week: "день недели", is_weekend: "выходной", gym_id: "зал",
  gym_type: "вид зала", gym_class: "класс зала", temperature: "температура",
  precipitation: "осадки", lag_168: "неделю назад", lag_24: "вчера",
  mean_same_hour_4w: "среднее за 4 недели",
};

// 6 → «6,0 п.п.» (процентные пункты загрузки)
export const pp = (v) => `${Number(v).toFixed(1).replace(".", ",")} п.п.`;
// 5.53 → «5,5» (людей)
export const num = (v) => Number(v).toFixed(1).replace(".", ",");
// ["2026-12-01", "2026-12-14"] → «01.12–14.12.2026»
export const period = (p) => `${shortDate(p[0])}–${shortDate(p[1])}.${p[1].slice(0, 4)}`;
// 10666 → «10 666»
export const thousands = (n) => Math.round(n).toLocaleString("ru-RU");
// 4 337 000 → «4,3 млн сом»
export const millions = (n) => `${(n / 1e6).toFixed(1).replace(".", ",")} млн сом`;
// 0.209 → «+21%», −0.087 → «−9%»
export const percentChange = (v) => `${v < 0 ? "−" : "+"}${Math.abs(Math.round(v * 100))}%`;
