// Страница «Карта» (docs/SCALE.md C): спортзалы Бишкека из OpenStreetMap.
// Из OSM — только координаты. Класс, цены, загрузка смоделированы, залы не наши партнёры: «Зал №37 (демо)».
import { HOURS, CLASS_NAMES, TYPE_NAMES, MAP_PARTNERS } from "./config.js";
import { visitPrice } from "./pricing.js";
import { loadJSON, bishkekNow, pickDays } from "./data.js";
import { som, hh, esc, loadLevel, loadText, ring, COLORS, setupPage, showFatal, onThemeChange } from "./ui.js";

const CENTER = { lat: 42.8765, lon: 74.6038, label: "от центра Бишкека (площадь Ала-Тоо)" };
const TOP_N = 20;
const SORTS = [["cheap", "Дешевле сейчас"], ["empty", "Меньше людей"], ["near", "Ближе"]];

let gyms = [];       // залы из osm_gyms.json
let forecast;        // map_forecast.json: загрузка по часам на сегодня и завтра
let days;            // { today, tomorrow, isDemoDay }
let sort = "cheap";
let origin = CENTER; // откуда считаем расстояние
let map = null;
const markers = {};  // id зала → кружок на карте

const $ = (id) => document.getElementById(id);
// Настоящее название — только у партнёров с письменным согласием, у остальных «Зал №N (демо)»
const isPartner = (g) => Boolean(MAP_PARTNERS[g.osm_id]);
const nameOf = (g) => MAP_PARTNERS[g.osm_id] || g.name;

// Расстояние по прямой, км
function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180 * Math.cos(a.lat * Math.PI / 180);
  return 6371 * Math.hypot(dLat, dLon);
}

// Загрузка «сейчас» по прогнозу. Ночью зал закрыт — берём ближайший час открытия (07:00).
function nowInfo(gym) {
  const clock = bishkekNow();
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

function whenText(x) {
  if (x.openNow) return "сейчас";
  return `${x.day === days.today ? "сегодня" : "завтра"} в ${hh(x.hour)}`;
}

function cardHtml(x) {
  const g = x.gym;
  return `<div class="map-card">
    <div class="gym-top">
      <div><b>${esc(nameOf(g))}</b>${isPartner(g) ? ' <span class="pill lime tiny">партнёр</span>' : ""}
        <div class="muted small">${TYPE_NAMES[g.type]} · ${CLASS_NAMES[g.class]} · ${x.km.toFixed(1).replace(".", ",")} км</div></div>
      <div class="ring-box">${ring(x.L, 56)}</div>
    </div>
    <div class="lvl-text ${loadLevel(x.L)} small">${whenText(x)}: ${loadText(x.L)} (прогноз AI)</div>
    <div><span class="accent" style="font-weight:800;font-size:20px">${x.price === null ? "мест нет" : som(x.price)}</span>
      <span class="muted small"> · в этом зале ${g.price_min}–${g.price_max} сом</span></div>
    <div class="muted small">${isPartner(g)
      ? "Партнёр пилота. Загрузка и цена здесь — прогноз AI (смоделировано), бронь — на странице «Клиент»."
      : "Смоделировано. Не наш партнёр, бронь недоступна."}</div>
  </div>`;
}

// ---------- Карта ----------

function drawMap(list) {
  if (!window.L) {
    $("map").innerHTML = `<p class="muted" style="padding:16px">Карта не загрузилась (нет доступа к cdn.jsdelivr.net). Список залов — ниже.</p>`;
    return;
  }
  if (!map) {
    // Не ближе 15-го масштаба: дальше подложка OSM подписывает здания и залы настоящими названиями,
    // а рядом с выдуманными цифрами реальные названия не показываем (docs/SCALE.md)
    map = L.map("map", { scrollWheelZoom: false, maxZoom: 15 }).setView([CENTER.lat, CENTER.lon], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 15,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    }).addTo(map);
  }
  for (const x of list) {
    const style = { radius: 8, color: COLORS.bg, weight: 2, fillColor: COLORS[loadLevel(x.L)], fillOpacity: 0.95 };
    if (!markers[x.gym.id]) {
      markers[x.gym.id] = L.circleMarker([x.gym.lat, x.gym.lon], style).addTo(map);
    }
    markers[x.gym.id].setStyle(style).bindPopup(cardHtml(x));
  }
}

// ---------- Список 20 лучших ----------

function sorted(list) {
  const key = {
    cheap: (x) => (x.price === null ? Infinity : x.price + x.L), // при равной цене — где меньше людей
    empty: (x) => x.L,
    near: (x) => x.km,
  }[sort];
  return list.slice().sort((a, b) => key(a) - key(b));
}

function renderSort() {
  $("mapSort").innerHTML = `<div class="filter-row" role="group" aria-label="Сначала">
    <span class="filter-label">Сначала</span>
    ${SORTS.map(([v, t]) => `<button class="pill ${sort === v ? "active" : ""}" data-sort="${v}" aria-pressed="${sort === v}">${t}</button>`).join("")}
  </div>`;
}

function renderList(list) {
  const top = sorted(list).slice(0, TOP_N);
  $("listTitle").textContent = `${top.length} лучших из ${list.length} залов`;
  $("listNote").textContent = `Залы карты смоделированы: загрузка — прогноз AI на синтетических данных, цены — по правилу демо-залов. Расстояние — ${origin.label}.`;
  $("mapList").innerHTML = top.map((x) => `<div class="card map-row">
      <div class="ring-box">${ring(x.L, 48)}</div>
      <div style="flex:1;min-width:0">
        <b>${esc(nameOf(x.gym))}</b>
        <div class="muted small">${TYPE_NAMES[x.gym.type]} · ${CLASS_NAMES[x.gym.class]} · ${x.km.toFixed(1).replace(".", ",")} км</div>
        <div class="small"><span class="lvl-text ${loadLevel(x.L)}">${loadText(x.L)}</span> · ${whenText(x)}</div>
      </div>
      <div style="text-align:right">
        <div class="accent" style="font-weight:800">${x.price === null ? "мест нет" : som(x.price)}</div>
        <button class="btn ghost small" data-show="${x.gym.id}">На карте</button>
      </div>
    </div>`).join("");
}

function renderAll() {
  const list = gyms.map(nowInfo);
  const any = list[0];
  $("mapWhen").textContent = any ? `цвет — загрузка ${whenText(any)} по прогнозу AI` : "";
  drawMap(list);
  renderList(list);
}

// ---------- Геолокация: только по кнопке и с разрешения браузера, никуда не отправляется ----------

function locate() {
  if (!navigator.geolocation) {
    $("originNote").textContent = "Браузер не умеет определять место — считаем от центра Бишкека.";
    return;
  }
  $("originNote").textContent = "Спрашиваем разрешение браузера…";
  navigator.geolocation.getCurrentPosition((pos) => {
    origin = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: "от вас" };
    $("originNote").textContent = "Расстояние — от вас. Место остаётся в этом браузере и никуда не отправляется.";
    sort = "near";
    renderSort();
    if (map) {
      L.circleMarker([origin.lat, origin.lon], { radius: 7, color: COLORS.accent, weight: 3, fillOpacity: 0 })
        .addTo(map).bindTooltip("Вы здесь");
      map.setView([origin.lat, origin.lon], 13);
    }
    renderAll();
  }, () => {
    $("originNote").textContent = "Нет разрешения на геолокацию — считаем от центра Бишкека (площадь Ала-Тоо).";
  }, { timeout: 10000 });
}

async function init() {
  try {
    const [osm, fc] = await Promise.all([loadJSON("osm_gyms.json"), loadJSON("map_forecast.json")]);
    gyms = osm.gyms;
    forecast = fc;
  } catch (err) {
    showFatal(err);
    return;
  }
  days = pickDays(forecast, bishkekNow().date);
  setupPage(forecast.source, days.isDemoDay, days.today);
  $("banner").textContent = "Карта: точки — спортзалы из OpenStreetMap · загрузка и цены смоделированы · это не наши партнёры";
  renderSort();
  renderAll();

  $("mapSort").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sort]");
    if (!b) return;
    sort = b.dataset.sort;
    renderSort();
    renderAll();
  });
  $("locate").addEventListener("click", locate);
  $("mapList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-show]");
    if (!b || !map) return;
    const m = markers[b.dataset.show];
    $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView(m.getLatLng(), 15);
    m.openPopup();
  });
  setInterval(renderAll, 60 * 1000); // время идёт — загрузка «сейчас» меняется
  onThemeChange(renderAll);          // новая тема — новые цвета точек
}

init();
