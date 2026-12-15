// Расчёты для страницы «Карта»: только данные, без React и без DOM.
// Реальные спортзалы Бишкека из OpenStreetMap (model/fetch_real_gyms.py): название, вид, адрес, сайт.
// Цифр о залах нет: они не подключены к FlexPass, загрузку и цены мы не выдумываем.
import { loadJSON } from "../../lib/data.js";
import { IS_SERVER, api } from "../../lib/api.js";

export const CENTER = { lat: 42.8765, lon: 74.6038, label: "от центра Бишкека (площадь Ала-Тоо)" };
export const TOP_N = 20;            // сколько залов в списке, пока не нажали «Показать все»
export const MAX_ZOOM = 18;
export const SORTS = [["near", "Ближе"], ["name", "По названию"]];

// Сервер: из базы (/api/map). Демо и GitHub Pages: файл data/real_gyms.json. Формат один и тот же.
export async function loadMapData() {
  return IS_SERVER ? api("/api/map") : loadJSON("real_gyms.json");
}

// Виды залов, которые есть на карте («тренажёрный зал», «йога», …) — для фильтра
export const kindsOf = (gyms) => [...new Set(gyms.map((g) => g.kind).filter(Boolean))].sort();

// Расстояние по прямой, км (только для сортировки «Ближе» — на экран не выводим)
export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180 * Math.cos(a.lat * Math.PI / 180);
  return 6371 * Math.hypot(dLat, dLon);
}

// Поиск по названию и адресу, фильтр по виду
export function filterList(gyms, { kind, query }) {
  const q = query.trim().toLowerCase();
  return gyms.filter((g) => (!kind || g.kind === kind)
    && (!q || g.name.toLowerCase().includes(q) || (g.address || "").toLowerCase().includes(q)));
}

// «Ближе» — от центра или от пользователя; «По названию» — по алфавиту. Залы без названия в OSM — в конце.
export function sortList(gyms, sort, origin) {
  const named = (g) => (g.has_name ? 0 : 1);
  const byName = (a, b) => a.name.localeCompare(b.name, "ru");
  const byNear = (a, b) => distanceKm(origin, a) - distanceKm(origin, b);
  return gyms.slice().sort((a, b) => named(a) - named(b) || (sort === "name" ? byName(a, b) : byNear(a, b)));
}

// Ссылки «Открыть в картах»: по координатам, без запросов к чужим API
export const googleMapsUrl = (g) => `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lon}`;
export const osmUrl = (g) => `https://www.openstreetmap.org/?mlat=${g.lat}&mlon=${g.lon}#map=18/${g.lat}/${g.lon}`;

// Сайт зала из OSM: Instagram или сайт. Без http — добавляем, иначе ссылка не откроется.
export function websiteOf(g) {
  if (!g.website) return null;
  const url = /^https?:\/\//i.test(g.website) ? g.website : `https://${g.website}`;
  const label = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return { url, label };
}
