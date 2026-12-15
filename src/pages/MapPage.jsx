// Страница «Карта»: реальные спортзалы Бишкека из OpenStreetMap — названия, виды, адреса.
// Залы не подключены к FlexPass: загрузки и цен у них нет, и мы их не выдумываем.
// Сервер: данные из базы (/api/map), без сервера — файл data/real_gyms.json (model/fetch_real_gyms.py).
import { useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import { useLoad } from "../hooks/useSiteData.js";
import { CENTER, TOP_N, loadMapData, kindsOf, filterList, sortList } from "../components/map/mapLogic.js";
import SortPills from "../components/map/SortPills.jsx";
import GymMap from "../components/map/GymMap.jsx";
import MapList from "../components/map/MapList.jsx";

const BANNER = "Карта: реальные спортзалы из OpenStreetMap · залы не подключены к FlexPass — загрузки и цен нет";

export default function MapPage() {
  const { data, error } = useLoad("map", loadMapData);
  const [sort, setSort] = useState("near");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);          // показать весь список, а не первые TOP_N
  const [origin, setOrigin] = useState(CENTER);   // откуда считаем «ближе»
  const [originNote, setOriginNote] = useState("«Ближе» — от центра Бишкека (площадь Ала-Тоо).");
  const mapRef = useRef(null);     // карта Leaflet
  const markersRef = useRef({});   // osm_id → точка на карте

  // Геолокация: только по кнопке и с разрешения браузера, никуда не отправляется
  function locate() {
    if (!navigator.geolocation) {
      setOriginNote("Браузер не умеет определять место — «ближе» считаем от центра Бишкека.");
      return;
    }
    setOriginNote("Спрашиваем разрешение браузера…");
    navigator.geolocation.getCurrentPosition((pos) => {
      const me = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: "от вас" };
      setOrigin(me);
      setOriginNote("«Ближе» — от вас. Место остаётся в этом браузере и никуда не отправляется.");
      setSort("near");
      mapRef.current?.setView([me.lat, me.lon], 14);
    }, () => {
      setOriginNote("Нет разрешения на геолокацию — «ближе» считаем от центра Бишкека.");
    }, { timeout: 10000 });
  }

  // «На карте»: прокрутить к карте, приблизить зал и открыть его карточку
  function showOnMap(id) {
    const map = mapRef.current;
    const marker = markersRef.current[id];
    if (!map || !marker) return;
    map.getContainer().scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView(marker.getLatLng(), 17);
    marker.openPopup();
  }

  if (error) {
    return (
      <Layout banner={{ text: BANNER }} active="client" title="FlexPass — залы Бишкека на карте" tabs>
        <main className="container"><FatalError error={error} /></main>
      </Layout>
    );
  }

  const list = data ? sortList(filterList(data.gyms, { kind, query }), sort, origin) : [];
  const shown = all ? list : list.slice(0, TOP_N);
  const me = origin === CENTER ? null : origin;

  return (
    <Layout banner={{ text: BANNER }} active="client" title="FlexPass — залы Бишкека на карте" tabs>
      <main className="container">
        <h1 style={{ marginTop: 16 }}>Спортзалы Бишкека на карте</h1>
        <p className="card map-note">
          <b>Это настоящие залы города: названия и адреса — из OpenStreetMap.</b>{" "}
          Они пока не подключены к FlexPass, поэтому загрузку и цены мы не показываем — этих данных у нас нет.
          Бронировать можно демо-залы во вкладке «Залы». Так будет выглядеть город, когда залы подключатся.
        </p>

        {data && (
          <>
            <SortPills sort={sort} onSort={setSort} kinds={kindsOf(data.gyms)} kind={kind} onKind={setKind}
              query={query} onQuery={setQuery} />
            <div className="row" style={{ flexWrap: "wrap", margin: "8px 0 12px" }}>
              <button className="btn ghost small" id="locate" onClick={locate}>Рядом со мной</button>
              <span className="muted small" id="originNote">{originNote}</span>
            </div>

            <GymMap list={list} me={me} mapRef={mapRef} markersRef={markersRef} />
            <div className="legend">
              <span><i className="sw-accent"></i>зал с названием в OSM</span>
              <span><i className="sw-muted"></i>без названия в OSM</span>
              <span>наведите на точку — название, нажмите — адрес и ссылки</span>
            </div>

            <section className="section">
              <h2 id="listTitle">Залы</h2>
              <p className="section-note" id="listNote">
                {`Сначала ${sort === "near" ? `ближайшие — ${origin.label}` : "по алфавиту"}. Источник: OpenStreetMap (ODbL), данные из OSM могут быть неполными.`}
              </p>
              {list.length ? <MapList list={shown} onShow={showOnMap} />
                : <p className="muted">Ничего не нашли. Измените поиск или вид зала.</p>}
              {!all && list.length > TOP_N && (
                <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setAll(true)}>Показать все</button>
              )}
            </section>
          </>
        )}
      </main>
    </Layout>
  );
}
