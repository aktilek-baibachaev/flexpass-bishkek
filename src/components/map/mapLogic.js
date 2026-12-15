// Расчёты для страницы «Карта» (раньше в js/map.js): только данные, без React и без DOM.
// Из OpenStreetMap — только координаты. Класс, цены, загрузка смоделированы, залы не наши партнёры: «Зал №37 (демо)».
import { HOURS, MAP_PARTNERS } from "../../lib/config.js";
import { visitPrice } from "../../lib/pricing.js";
import { loadJSON, bishkekNow, pickDays } from "../../lib/data.js";
import { hh } from "../../lib/format.js";

export const CENTER = { lat: 42.8765, lon: 74.6038, label: "от центра Бишкека (площадь Ала-Тоо)" };
export const TOP_N = 20;
export const SORTS = [["cheap", "Дешевле сейчас"], ["empty", "Меньше людей"], ["near", "Ближе"]];

// Не ближе 15-го масштаба: дальше подложка OSM подписывает здания и залы настоящими названиями,
// а рядом с выдуманными цифрами реальные названия не показываем (docs/SCALE.md)
export const MAX_ZOOM = 15;

// Залы из osm_gyms.json и прогноз map_forecast.json (загрузка по часам на сегодня и завтра).
// days = { today, tomorrow, isDemoDay } выбираем один раз, при загрузке — как в старой версии.
export async function loadMapData() {
  const [osm, forecast] = await Promise.all([loadJSON("osm_gyms.json"), loadJSON("map_forecast.json")]);
  return { gyms: osm.gyms, forecast, days: pickDays(forecast, bishkekNow().date) };
}

// Настоящее название — только у партнёров с письменным согласием, у остальных «Зал №N (демо)»
export const isPartner = (g) => Boolean(MAP_PARTNERS[g.osm_id]);
export const nameOf = (g) => MAP_PARTNERS[g.osm_id] || g.name;

// Расстояние по прямой, км
export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180 * Math.cos(a.lat * Math.PI / 180);
  return 6371 * Math.hypot(dLat, dLon);
}

// 2.345 → «2,3 км»
export const kmText = (km) => `${km.toFixed(1).replace(".", ",")} км`;

// Загрузка «сейчас» по прогнозу. Ночью зал закрыт — берём ближайший час открытия (07:00).
// clock — bishkekNow(), origin — откуда считаем расстояние.
export function nowInfo(gym, { forecast, days }, clock, origin) {
  let day = days.today;
  let hour = clock.hour;
  if (!HOURS.includes(hour)) {
    if (hour > HOURS[HOURS.length - 1] && days.tomorrow) day = days.tomorrow;
    hour = HOURS[0];
  }
  const L = forecast.gyms[gym.id][day][HOURS.indexOf(hour)];
  return {
    gym, L, hour, day,
    openNow: HOURS.includes(clock.hour),
    price: visitPrice(gym, L), // null — мест нет
    km: distanceKm(origin, gym),
  };
}

// «сейчас», «сегодня в 07:00» или «завтра в 07:00»
export function whenText(x, days) {
  if (x.openNow) return "сейчас";
  return `${x.day === days.today ? "сегодня" : "завтра"} в ${hh(x.hour)}`;
}

// Три сортировки списка
const SORT_KEYS = {
  cheap: (x) => (x.price === null ? Infinity : x.price + x.L), // при равной цене — где меньше людей
  empty: (x) => x.L,
  near: (x) => x.km,
};

export function sortList(list, sort) {
  const key = SORT_KEYS[sort];
  return list.slice().sort((a, b) => key(a) - key(b));
}
