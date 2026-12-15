// Страница «Карта» (docs/SCALE.md C): спортзалы Бишкека из OpenStreetMap.
// Из OSM — только координаты. Класс, цены, загрузка смоделированы, залы не наши партнёры: «Зал №37 (демо)».
import { useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import { useLoad } from "../hooks/useSiteData.js";
import { useClock } from "../hooks/useClock.js";
import { CENTER, TOP_N, MAX_ZOOM, loadMapData, nowInfo, whenText, sortList } from "../components/map/mapLogic.js";
import SortPills from "../components/map/SortPills.jsx";
import GymMap from "../components/map/GymMap.jsx";
import MapList from "../components/map/MapList.jsx";

// Плашка: пока данные грузятся (и при ошибке) — текст из старой map.html, после загрузки — из старого map.js
const BANNER_LOADING = "Карта: точки из OpenStreetMap, загрузка и цены смоделированы";
const BANNER = "Карта: точки — спортзалы из OpenStreetMap · загрузка и цены смоделированы · это не наши партнёры";

export default function MapPage() {
  const { data, error } = useLoad("map", loadMapData);
  const clock = useClock(); // время идёт — загрузка «сейчас» меняется
  const [sort, setSort] = useState("cheap");
  const [origin, setOrigin] = useState(CENTER); // откуда считаем расстояние
  const [originNote, setOriginNote] = useState("Расстояние — от центра Бишкека (площадь Ала-Тоо).");
  const mapRef = useRef(null);     // карта Leaflet
  const markersRef = useRef({});   // id зала → кружок на карте

  // Геолокация: только по кнопке и с разрешения браузера, никуда не отправляется
  function locate() {
    if (!navigator.geolocation) {
      setOriginNote("Браузер не умеет определять место — считаем от центра Бишкека.");
      return;
    }
    setOriginNote("Спрашиваем разрешение браузера…");
    navigator.geolocation.getCurrentPosition((pos) => {
      const me = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: "от вас" };
      setOrigin(me);
      setOriginNote("Расстояние — от вас. Место остаётся в этом браузере и никуда не отправляется.");
      setSort("near");
      mapRef.current?.setView([me.lat, me.lon], 13);
    }, () => {
      setOriginNote("Нет разрешения на геолокацию — считаем от центра Бишкека (площадь Ала-Тоо).");
    }, { timeout: 10000 });
  }

  // «На карте»: прокрутить к карте, приблизить зал и открыть его карточку
  function showOnMap(id) {
    const map = mapRef.current;
    const marker = markersRef.current[id];
    if (!map || !marker) return;
    map.getContainer().scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView(marker.getLatLng(), MAX_ZOOM);
    marker.openPopup();
  }

  if (error) {
    return (
      <Layout banner={{ text: BANNER_LOADING }} active="client" title="FlexPass — залы Бишкека на карте" tabs>
        <main className="container"><FatalError error={error} /></main>
      </Layout>
    );
  }

  // Все залы с загрузкой и ценой «сейчас», и 20 лучших по выбранной сортировке
  const list = data ? data.gyms.map((g) => nowInfo(g, data, clock, origin)) : [];
  const top = sortList(list, sort).slice(0, TOP_N);
  const me = origin === CENTER ? null : origin;

  return (
    <Layout banner={{ text: data ? BANNER : BANNER_LOADING }} active="client" title="FlexPass — залы Бишкека на карте" tabs>
      <main className="container">
        <h1 style={{ marginTop: 16 }}>Залы Бишкека на карте</h1>
        <p className="card map-note">
          <b>Точки — адреса спортзалов из OpenStreetMap. Загрузка и цены смоделированы, эти залы не наши партнёры.</b>{" "}
          Так выглядел бы сервис, если подключить все залы города. Названия залов не показываем.
          Бронировать можно только демо-залы на странице «Клиент».
        </p>

        {data && (
          <>
            <SortPills sort={sort} onChange={setSort} />
            <div className="row" style={{ flexWrap: "wrap", margin: "8px 0 12px" }}>
              <button className="btn ghost small" id="locate" onClick={locate}>Рядом со мной</button>
              <span className="muted small" id="originNote">{originNote}</span>
            </div>

            <GymMap list={list} days={data.days} me={me} mapRef={mapRef} markersRef={markersRef} />
            <div className="legend">
              <span><i className="sw-green"></i>{"свободно (< 40%)"}</span>
              <span><i className="sw-yellow"></i>средне</span>
              <span><i className="sw-red"></i>{"много людей (> 75%)"}</span>
              <span id="mapWhen">{list.length > 0 ? `цвет — загрузка ${whenText(list[0], data.days)} по прогнозу AI` : ""}</span>
            </div>

            <section className="section">
              <h2 id="listTitle">{`${top.length} лучших из ${list.length} залов`}</h2>
              <p className="section-note" id="listNote">
                {`Залы карты смоделированы: загрузка — прогноз AI на синтетических данных, цены — по правилу демо-залов. Расстояние — ${origin.label}.`}
              </p>
              <MapList top={top} days={data.days} onShow={showOnMap} />
            </section>
          </>
        )}
      </main>
    </Layout>
  );
}
