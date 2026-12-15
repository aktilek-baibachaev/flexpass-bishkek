// Расчёты страницы «Клиент» (без разметки): один час зала, ближайшие часы, «AI советует»,
// свободные окна, отмена брони. Почти всё зависит от данных сайта (site) и времени в Бишкеке (clock),
// поэтому функции собраны в clientLogic(site, clock) — страница создаёт его при каждой перерисовке.
import {
  HOURS, DAY_HOURS, HINT, TARIFFS, CANCEL_FREE_MINUTES, LATE_CANCEL_REFUND, NO_SHOW_REFUND, TYPE_FILTER,
} from "../../lib/config.js";
import { visitPrice, closeReason, isAlmostFull, currentLoad, cancelTerms, noShowRefund } from "../../lib/pricing.js";
import * as store from "../../lib/store.js";
import { som, weekday } from "../../lib/format.js";

// Почему час купить нельзя — подпись на кнопке часа
export const REASON_TEXT = { full: "мест нет", gym: "зал закрыл час", quota: "наши места кончились", past: "прошло" };
// Статус брони → подпись и цвет значка
export const STATUS = {
  pending: ["ожидает", "yellow"], arrived: ["пришёл", "green"], cancelled: ["отменена", "grey"],
  late_cancel: ["поздняя отмена", "grey"], no_show: ["не пришёл", "red"],
};

// Правило отмены (§2.1 п.5) — текст собираем из чисел в config.js, чтобы он не разошёлся с расчётом
export const pctOf = (x) => `${Math.round(x * 100)}%`;
export const FREE_TEXT = CANCEL_FREE_MINUTES === 60 ? "1 час" : `${CANCEL_FREE_MINUTES} мин`;
export const CANCEL_RULE = `Отмена за ${FREE_TEXT} до начала и раньше — вернём 100% на баланс. Позже, но до начала часа — ${pctOf(LATE_CANCEL_REFUND)}, остальное получат зал и сервис. Не пришли и не отменили — ${NO_SHOW_REFUND ? `вернём ${pctOf(NO_SHOW_REFUND)}` : "деньги не вернутся"}: зал держал для вас место.`;
export const PILOT_CANCEL_RULE = "Отменить можно в любое время до начала часа. Оплата залу на месте по цене брони.";

// Тариф клиента (в пилоте всегда «Без тарифа» — все залы)
export const currentTariff = () => TARIFFS.find((t) => t.id === store.tariff());

// Сколько минут до начала часа брони (дни «сегодня» и «завтра» берём из прогноза)
export function minutesUntil(site, clock, b) {
  const dayIndex = b.date === site.today ? 0 : b.date === site.tomorrow ? 1 : b.date < site.today ? -99 : 99;
  return (dayIndex * 24 + b.hour - clock.hour) * 60 - clock.minute;
}

// До какого времени отмена бесплатная: «17:00»
function freeUntil(b) {
  const m = b.hour * 60 - CANCEL_FREE_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// Пометка под бронью в «Мои визиты»: сколько вернётся или вернулось. left — минут до начала.
export function visitNote(b, status, left) {
  if (store.IS_PILOT) return "";
  if (status === "pending" && left >= CANCEL_FREE_MINUTES) return `отмена бесплатно до ${freeUntil(b)}`;
  if (status === "pending" && left > 0) {
    return `до начала ${left} мин: при отмене вернётся ${pctOf(LATE_CANCEL_REFUND)} — ${som(cancelTerms(b.price, left).refund)}`;
  }
  if (status === "late_cancel") return `поздняя отмена: вернулось ${som(b.refund)} из ${som(b.price)}`;
  if (status === "cancelled") return `вернулось на баланс ${som(b.refund ?? b.price)}`;
  if (status === "no_show") {
    return `не пришли: на баланс возвращается ${som(b.refund ?? noShowRefund(b.price))} из ${som(b.price)} (${pctOf(NO_SHOW_REFUND)}), остальное — залу за место`;
  }
  return "";
}

// Условия отмены брони b, если до её начала left минут: { refund, late } или null — отменить нельзя.
// В пилоте платят залу на месте, денег мы не списывали — отмена без денег.
export function cancelTermsOf(b, left) {
  if (!b || b.status !== "pending") return null;
  if (store.IS_PILOT) return left > 0 ? { refund: 0, late: false } : null;
  return cancelTerms(b.price, left);
}

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function clientLogic(site, clock) {
  const gymById = (id) => site.gyms.find((g) => g.id === id);
  const isOpenNow = () => HOURS.includes(clock.hour);
  // «сегодня», «завтра» или «Пн» — рядом всегда дата
  const dayWord = (day) => (day === site.today ? "сегодня" : day === site.tomorrow ? "завтра" : weekday(day));
  // Дни прогноза, начиная с сегодняшнего; бронировать можно только сегодня и завтра
  const weekDays = () => site.forecast.days.filter((d) => d >= site.today);
  const canBook = (day) => day === site.today || day === site.tomorrow;

  // ---------- Один час зала: загрузка, цена, открыта ли продажа ----------

  // Сколько наших броней на этот час (отменённые место не занимают)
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

  // ---------- Список залов ----------

  // Залы под выбранные фильтры (без учёта тарифа)
  function filteredGyms(filters) {
    const { district: d, class: c, type: t } = filters;
    return site.gyms.filter((g) => (!d || g.district === d) && (!c || g.class === c) && (!t || TYPE_FILTER[t].includes(g.type)));
  }

  // По чему сортировать: «Дешевле сейчас» — цена, «Меньше людей» — загрузка
  function sortKey(gym, mode) {
    const s = isOpenNow() ? slot(gym, site.today, clock.hour) : upcomingSlots(gym).find((x) => x.open);
    if (!s) return Infinity;
    if (mode === "cheap") return s.open ? s.price : Infinity;
    return s.L;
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
  function adviceOptions(filters) {
    const tariff = currentTariff();
    const gyms = filteredGyms(filters).filter((g) => tariff.classes.includes(g.class));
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

  // ---------- Статистика (docs/SCALE.md, часть F): всё по прогнозу AI ----------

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

  // ---------- Окно зала: «Лучшие часы недели» ----------

  // 3 самых свободных окна зала. Окно — 2 часа подряд (например, 21:00 и 22:00);
  // по одному окну на день, чтобы советы были про разные дни.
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

  return {
    site, clock, gymById, isOpenNow, dayWord, weekDays, canBook,
    slot, upcomingSlots, cheaperSoon, filteredGyms, sortKey, adviceOptions,
    avgLoad, dayLoad, freeWindows, bestWindows, avgDayPrice,
    minutesUntil: (b) => minutesUntil(site, clock, b),
  };
}
