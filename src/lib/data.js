// Загрузка JSON из public/data/ (их делает Python) и «сегодня» по времени Бишкека.
import { TYPE_NAMES, CLASS_NAMES } from "./config.js";
import * as store from "./store.js";

export async function loadJSON(name) {
  // BASE_URL — «/flexpass-bishkek/» из vite.config.js: так путь верный и в npm run dev, и на GitHub Pages
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Не удалось загрузить data/${name} (${res.status})`);
  return res.json();
}

// Дата и час в Бишкеке — не зависят от часового пояса компьютера.
export function bishkekNow(now = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bishkek", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), now };
}

// Какой день из forecast.json считать «сегодня». Если сегодняшней даты в файле нет —
// берём первый день и честно пишем «демо-день» (docs/SPEC.md §6).
export function pickDays(forecast, todayDate) {
  let i = forecast.days.indexOf(todayDate);
  const isDemoDay = i < 0;
  if (isDemoDay) i = 0;
  return { today: forecast.days[i], tomorrow: forecast.days[i + 1] || null, isDemoDay };
}

// Похожий демо-зал для прогноза пилотного зала: тот же вид и класс → тот же вид → тот же класс → первый
function similarDemoGym(gym, demoGyms) {
  return demoGyms.find((d) => d.type === gym.type && d.class === gym.class)
    || demoGyms.find((d) => d.type === gym.type)
    || demoGyms.find((d) => d.class === gym.class)
    || demoGyms[0];
}

// Пилот: залы из Таблицы. Своей истории посещений у них пока нет, поэтому прогноз берём
// у похожего демо-зала (синтетические данные) — об этом честно пишет плашка вверху.
function pilotSite(demoGyms, forecast) {
  const gyms = store.pilotGyms().map((g) => ({
    ...g,
    type: TYPE_NAMES[g.type] ? g.type : "gym",          // неизвестный вид — как тренажёрный
    class: CLASS_NAMES[g.class] ? g.class : "standard",
  }));
  const byGym = {};
  for (const g of gyms) {
    g.forecast_from = similarDemoGym(g, demoGyms);
    byGym[g.id] = forecast.gyms[g.forecast_from.id];
  }
  return { gyms, forecast: { ...forecast, source: "pilot", gyms: byGym } };
}

// Всё, что нужно страницам «Клиент» и «Зал».
export async function loadSiteData() {
  const [gymsFile, forecast] = await Promise.all([loadJSON("gyms.json"), loadJSON("forecast.json")]);
  const clock = bishkekNow();
  const days = pickDays(forecast, clock.date);
  if (!store.IS_PILOT) return { gyms: gymsFile.gyms, forecast, ...days };
  await store.start();
  return { ...pilotSite(gymsFile.gyms, forecast), ...days };
}
