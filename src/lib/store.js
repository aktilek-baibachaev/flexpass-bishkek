// Хранилище сайта: баланс, тариф, брони, настройки залов, «сейчас в зале».
// Один интерфейс для всего остального кода (docs/SPEC.md §7), три режима:
// - демо: localStorage этого браузера;
// - сервер: бэкенд FastAPI + PostgreSQL (lib/api.js, BACKEND.md) — данные общие для всех браузеров;
// - пилот: Google Таблица через Apps Script (docs/PILOT.md, PILOT_API_URL в config.js).
// В режимах «сервер» и «пилот» состояние читаем по таймеру и после каждого действия;
// чтение для страниц — синхронное, из последней копии.
import { START_BALANCE, PILOT_API_URL } from "./config.js";
import { gymShare, cancelTerms, noShowRefund } from "./pricing.js";
import { IS_SERVER, API_BASE, api } from "./api.js";
import { bishkekNow } from "./clock.js";

export { IS_SERVER, API_BASE };

// Проверка пилота на своём компьютере: http://localhost:5173/flexpass-bishkek/?pilot=local (npm run dev)
// (сервер-имитация: node pilot/local_server.mjs). Выключить: ?pilot=off
const LOCAL_TEST_API = "http://localhost:8001";
const mode = new URLSearchParams(location.search).get("pilot");
if (mode === "local") sessionStorage.setItem("fp_pilot_local", "1");
if (mode === "off") sessionStorage.removeItem("fp_pilot_local");
const API_URL = IS_SERVER ? "" // серверный режим главнее пилота
  : PILOT_API_URL || (sessionStorage.getItem("fp_pilot_local") && location.hostname === "localhost" ? LOCAL_TEST_API : "");

export const IS_PILOT = Boolean(API_URL);
const POLL_SECONDS = IS_SERVER ? 15 : 30;

const KEYS = {
  balance: "fp_balance", tariff: "fp_tariff", bookings: "fp_bookings",
  settings: "fp_gym_settings", people: "fp_people_now", visits: "fp_marked_visits",
  mine: "fp_pilot_mine", // пилот: мои брони в этом браузере (на сервере нет имён)
};
const CLIENT_KEY = "fp_client_token";     // сервер: анонимный клиент этого браузера (без имени и телефона)
const ADMIN_PREFIX = "fp_admin_";         // сервер: сессия зала в этой вкладке (после кода доступа)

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

// ---------- Сервер: связь с бэкендом ----------

let srv = { site: null, settings: {}, live: {}, slots: [], me: null, admin: {}, syncedAt: null, error: null };
const clientToken = () => localStorage.getItem(CLIENT_KEY) || "";
const adminToken = (gymId) => sessionStorage.getItem(ADMIN_PREFIX + gymId) || "";
const adminGymIds = () => Object.keys(sessionStorage).filter((k) => k.startsWith(ADMIN_PREFIX)).map((k) => k.slice(ADMIN_PREFIX.length));

async function ensureClient() {
  if (clientToken()) return;
  const c = await api("/api/clients", { method: "POST" });
  localStorage.setItem(CLIENT_KEY, c.token);
}

// Мой баланс и брони. Токен не принят (базу пересоздали) — заводим нового анонимного клиента.
async function loadMe() {
  try {
    return await api("/api/me", { token: clientToken() });
  } catch (err) {
    if (err.status !== 401) throw err;
    localStorage.removeItem(CLIENT_KEY);
    await ensureClient();
    return api("/api/me", { token: clientToken() });
  }
}

// Брони зала с кодами и ценами — только с сессией зала. Сессия кончилась — забываем её.
async function loadAdmin(gymId) {
  try {
    return (await api(`/api/admin/gyms/${gymId}/bookings`, { token: adminToken(gymId) })).bookings;
  } catch (err) {
    if (err.status !== 401) throw err;
    sessionStorage.removeItem(ADMIN_PREFIX + gymId);
    return null;
  }
}

async function refreshServer() {
  try {
    await ensureClient();
    const [state, me] = await Promise.all([api("/api/state"), loadMe()]);
    const admin = {};
    for (const gymId of adminGymIds()) {
      const list = await loadAdmin(gymId);
      if (list) admin[gymId] = list;
    }
    srv = { ...srv, settings: state.settings, live: state.people_now, slots: state.slots, me, admin,
      syncedAt: new Date(), error: null };
  } catch (err) {
    srv.error = `Нет связи с сервером FlexPass: ${err.message}`;
  }
  notify();
}

// Действие на сервере: ошибку бросаем дальше (её текст покажет страница), состояние перечитываем всегда
async function act(path, opts) {
  try {
    return await api(path, opts);
  } finally {
    await refreshServer();
  }
}

export const serverSite = () => srv.site;
export const serverStatus = () => ({ syncedAt: srv.syncedAt, error: srv.error });

// ---------- Пилот: связь с Apps Script ----------

let pilot = { settings: [], live: {}, bookings: [], arrivedTotal: null, syncedAt: null, error: null };

async function refreshPilot() {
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

// Прочитать состояние с сервера (пилот или бэкенд). Ошибка сети — оставляем последнюю копию и пишем, что связи нет.
export async function refresh() {
  if (IS_SERVER) return refreshServer();
  if (IS_PILOT) return refreshPilot();
  settleDemoNoShows();
}

// Отправить действие в Apps Script. Сервер ответил ошибкой — бросаем её текст, страница покажет его человеку.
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
  await refreshPilot();
  if (!data.ok) throw new Error(data.error || "Ошибка сервера");
  return data;
}

// Начать работу: первая загрузка и опрос по таймеру (в демо — проверка неявок раз в 30 секунд).
// Страницы сайта зовут start() каждая сама, а таймер нужен один: запоминаем первый запуск.
let starting = null;
export function start() {
  if (!starting) {
    starting = (async () => {
      if (IS_SERVER) {
        srv.site = await api("/api/site");
        await refreshServer();
        if (!srv.syncedAt) throw new Error(srv.error);
      } else if (IS_PILOT) {
        await refreshPilot();
        if (!pilot.syncedAt) throw new Error(pilot.error);
      } else {
        settleDemoNoShows();
      }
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

// Вход зала. Пилот: PIN (проверяет Таблица, хранится только в этой вкладке).
// Сервер: код доступа зала → сессия на 12 часов (токен только в этой вкладке).
const pinOf = (gymId) => sessionStorage.getItem(`fp_pin_${gymId}`) || "";
export const hasPin = (gymId) => Boolean(IS_SERVER ? adminToken(gymId) : pinOf(gymId));
export async function login(gymId, pin) {
  if (IS_SERVER) {
    const r = await api("/api/admin/login", { method: "POST", body: { gym_id: gymId, code: pin } });
    sessionStorage.setItem(ADMIN_PREFIX + gymId, r.token);
    await refreshServer();
    return;
  }
  await send({ action: "check_pin", gym_id: gymId, pin });
  sessionStorage.setItem(`fp_pin_${gymId}`, pin);
}
export function logout(gymId) {
  if (IS_SERVER) {
    const token = adminToken(gymId);
    if (token) api("/api/admin/logout", { method: "POST", token }).catch(() => {});
    sessionStorage.removeItem(ADMIN_PREFIX + gymId);
    delete srv.admin[gymId];
  }
  sessionStorage.removeItem(`fp_pin_${gymId}`);
  notify();
}

// ---------- Чтение ----------
// В пилоте баланса и тарифа нет: оплата на месте, доступны все залы.
export function balance() {
  if (IS_SERVER) return srv.me?.balance ?? 0;
  return IS_PILOT ? null : read(KEYS.balance, START_BALANCE);
}
export function tariff() {
  if (IS_SERVER) return srv.me?.tariff ?? "none";
  return IS_PILOT ? "none" : read(KEYS.tariff, "none");
}

// Все брони (для подсчёта мест и списка у зала).
// Сервер: у залов с открытой сессией — полный список с кодами и ценами, у остальных — только занятые места
// (зал, день, час, статус — без кодов, цен и клиентов).
export function bookings() {
  if (IS_SERVER) {
    const own = new Set(Object.keys(srv.admin));
    return [...Object.values(srv.admin).flat(), ...srv.slots.filter((s) => !own.has(s.gym_id))];
  }
  return IS_PILOT ? pilot.bookings : read(KEYS.bookings, []);
}

// Брони этого клиента. В пилоте — копии в браузере, статус берём с сервера.
export function myBookings() {
  if (IS_SERVER) return srv.me?.bookings ?? [];
  if (!IS_PILOT) return bookings();
  return read(KEYS.mine, []).map((b) => {
    const server = pilot.bookings.find((x) => x.code === b.code);
    return server ? { ...b, status: server.status } : b;
  });
}

// Визиты с отметкой «Пришёл». В пилоте клиент платит залу на месте всю цену, комиссии нет.
export function markedVisits() {
  if (IS_SERVER) {
    return Object.values(srv.admin).flat().filter((b) => b.status === "arrived")
      .map((b) => ({ code: b.code, gym_id: b.gym_id, price: b.price, share: gymShare(b.price), at: b.checked_in_at,
        is_synthetic: b.is_synthetic }));
  }
  if (!IS_PILOT) return read(KEYS.visits, []);
  return pilot.bookings.filter((b) => b.status === "arrived")
    .map((b) => ({ code: b.code, gym_id: b.gym_id, price: b.price, share: b.price, at: b.checked_in_at }));
}

// «Не пришёл» (неявка): бронь ещё «ожидает», а её час уже прошёл. Страница показывает этот статус сразу,
// а деньги (50% клиенту, docs/SPEC.md §2.1) начисляет сервер или, в демо, settleDemoNoShows.
// today и hour — «сегодня» и текущий час в Бишкеке, как их видит страница.
export function statusOf(b, today, hour) {
  const hourIsOver = b.date < today || (b.date === today && b.hour < hour);
  return b.status === "pending" && hourIsOver ? "no_show" : b.status;
}

// Демо: неявки — вернуть клиенту 50% цены на баланс, один раз (в пилоте денег нет, на сервере считает бэкенд)
function settleDemoNoShows() {
  if (IS_SERVER || IS_PILOT) return;
  const { date, hour } = bishkekNow();
  const list = read(KEYS.bookings, []);
  let back = 0;
  for (const b of list) {
    if (statusOf(b, date, hour) === "no_show" && b.status === "pending") {
      b.status = "no_show";
      b.refund = noShowRefund(b.price);
      back += b.refund;
    }
  }
  if (!back) return;
  save(KEYS.bookings, list);
  save(KEYS.balance, balance() + back);
  notify();
}

// Любая отмена, даже поздняя, освобождает место: такие брони не считаем в квоте и в графике зала
export const isCancelled = (b) => b.status === "cancelled" || b.status === "late_cancel";

export function peopleNow(gymId) {
  if (IS_SERVER) return srv.live[gymId] || null;
  return (IS_PILOT ? pilot.live[gymId] : read(KEYS.people, {})[gymId]) || null;
}

// Настройки зала: значения из gyms.json, поверх — то, что администратор сохранил.
// В пилоте — то, что сейчас в листе settings; на сервере — то, что в базе.
export function gymSettings(gym) {
  const saved = IS_SERVER ? srv.settings[gym.id] || {}
    : IS_PILOT ? pilot.settings.find((g) => g.id === gym.id) || {} : read(KEYS.settings, {})[gym.id] || {};
  return {
    price_min: saved.price_min ?? gym.price_min,
    price_max: saved.price_max ?? gym.price_max,
    max_our_per_hour: saved.max_our_per_hour ?? gym.max_our_per_hour,
    closed_hours: saved.closed_hours ?? gym.closed_hours ?? [],
  };
}

// ---------- Действия клиента ----------
export async function topUp(amount) {
  if (IS_SERVER) {
    await act("/api/me/topup", { method: "POST", body: { amount }, token: clientToken() });
    return;
  }
  save(KEYS.balance, balance() + amount);
  notify();
}

export async function chooseTariff(id, credit) {
  if (IS_SERVER) {
    await act("/api/me/tariff", { method: "POST", body: { tariff: id }, token: clientToken() });
    return;
  }
  save(KEYS.tariff, id);
  save(KEYS.balance, balance() + credit);
  notify();
}

// Бронь: деньги списываются сразу, при отмене возвращаются. В пилоте — оплата на месте.
// Возвращает сохранённую бронь (на сервере код брони выдаёт бэкенд).
export async function book(booking) {
  const b = { ...booking, status: "pending", created_at: new Date().toISOString() };
  if (IS_SERVER) {
    // expected_price: сервер проверит, что цена не изменилась, пока клиент выбирал
    return act("/api/bookings", { method: "POST", token: clientToken(),
      body: { gym_id: booking.gym_id, date: booking.date, hour: booking.hour, expected_price: booking.price } });
  }
  if (IS_PILOT) {
    await send({ action: "book", ...booking });
    save(KEYS.mine, [...read(KEYS.mine, []), b]);
    notify();
    return b;
  }
  save(KEYS.balance, balance() - booking.price);
  save(KEYS.bookings, [...bookings(), b]);
  notify();
  return b;
}

// Отмена (§2.1 п.5). minutesLeft — минут до начала часа брони (страница считает по часам Бишкека).
// За 60 минут и раньше — вернём всю цену («отменена»), позже — половину («поздняя отмена»).
// Пилот: оплата на месте, поэтому отмена без денег — в любое время до начала часа.
// Возвращает { refund, late } или null, если отменить нельзя.
export async function cancel(code, minutesLeft) {
  if (minutesLeft <= 0) return null;
  if (IS_SERVER) {
    const r = await act(`/api/bookings/${encodeURIComponent(code)}/cancel`, { method: "POST", token: clientToken() });
    return { refund: r.refund, late: r.late };
  }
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

// ---------- Действия зала (в пилоте нужен PIN, на сервере — код доступа зала) ----------
// «Пришёл»: бронь закрыта, зал получает цена × (1 − комиссия); в пилоте — всю цену на месте.
export async function checkIn(code) {
  if (IS_SERVER) {
    const b = bookings().find((x) => x.code === code);
    return act(`/api/admin/gyms/${b.gym_id}/checkin`, { method: "POST", body: { code }, token: adminToken(b.gym_id) });
  }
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
  if (IS_SERVER) {
    await act(`/api/admin/gyms/${gymId}/people`, { method: "POST", body: { n }, token: adminToken(gymId) });
    return;
  }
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
  if (IS_SERVER) {
    await act(`/api/admin/gyms/${gymId}/settings`, { method: "PUT", body: settings, token: adminToken(gymId) });
    return;
  }
  if (IS_PILOT) {
    await send({ action: "settings", gym_id: gymId, pin: pinOf(gymId), ...settings });
    return;
  }
  const all = read(KEYS.settings, {});
  all[gymId] = settings;
  save(KEYS.settings, all);
  notify();
}

// Демо и сервер: вернуть цены по умолчанию (в пилоте цены «по умолчанию» — те, что записаны в Таблице)
export async function resetGymSettings(gymId) {
  if (IS_SERVER) {
    await act(`/api/admin/gyms/${gymId}/settings/reset`, { method: "POST", token: adminToken(gymId) });
    return;
  }
  const all = read(KEYS.settings, {});
  delete all[gymId];
  save(KEYS.settings, all);
  notify();
}

// Сервер: выплаты зала — прошлые недели и отчёт CSV недели (их считает бэкенд)
export async function payoutHistory(gymId) {
  return (await api(`/api/admin/gyms/${gymId}/payouts/history`, { token: adminToken(gymId) })).weeks;
}
export async function downloadPayoutCsv(gymId, week) {
  const res = await api(`/api/admin/gyms/${gymId}/payouts.csv?week=${week}`, { token: adminToken(gymId) });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await res.blob());
  link.download = `flexpass-vyplaty-${gymId}-${week}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// «Сбросить демо»: всё к началу (только этот браузер, только демо-режим).
export async function resetDemo() {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  notify();
}
