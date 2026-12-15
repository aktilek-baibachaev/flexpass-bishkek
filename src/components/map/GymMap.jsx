// Карта Leaflet: подложка OpenStreetMap, точки реальных залов, при наведении — название, по клику — карточка.
//   list       — залы после фильтра (из real_gyms.json или /api/map)
//   me         — где пользователь после «Рядом со мной» ({ lat, lon }) или null
//   mapRef     — сюда попадёт карта Leaflet, markersRef — { osm_id: точка }:
//                через них страница двигает карту и открывает карточку («На карте», «Рядом со мной»)
import { MapContainer, TileLayer, CircleMarker, Popup, Tooltip } from "react-leaflet";
import { COLORS } from "../../lib/format.js";
import { useTheme } from "../../hooks/useTheme.js";
import { CENTER, MAX_ZOOM } from "./mapLogic.js";
import GymPopupCard from "./GymPopupCard.jsx";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';

export default function GymMap({ list, me, mapRef, markersRef }) {
  // Новая тема — компонент рисуется заново, и точки берут цвета новой темы (COLORS читает CSS-переменные)
  useTheme();

  return (
    // MapContainer не передаёт role и aria-label в свой div, поэтому они на обёртке
    <div role="region" aria-label="Карта спортзалов Бишкека">
      <MapContainer id="map" className="map" ref={mapRef}
        center={[CENTER.lat, CENTER.lon]} zoom={12} scrollWheelZoom={false} maxZoom={MAX_ZOOM}>
        <TileLayer url={TILES} maxZoom={MAX_ZOOM} attribution={ATTRIBUTION} />

        {list.map((g) => (
          <CircleMarker
            key={g.osm_id}
            ref={(marker) => { markersRef.current[g.osm_id] = marker; }}
            center={[g.lat, g.lon]}
            radius={8}
            pathOptions={{ color: COLORS.bg, weight: 2, fillColor: g.has_name ? COLORS.accent : COLORS.muted, fillOpacity: 0.95 }}
          >
            <Tooltip direction="top" offset={[0, -6]}>{g.name}</Tooltip>
            <Popup><GymPopupCard g={g} /></Popup>
          </CircleMarker>
        ))}

        {me && (
          <CircleMarker center={[me.lat, me.lon]} radius={7} pathOptions={{ color: COLORS.accent, weight: 3, fillOpacity: 0 }}>
            <Tooltip>Вы здесь</Tooltip>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  );
}
