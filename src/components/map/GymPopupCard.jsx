// Карточка зала во всплывающем окне на карте и в списке: название, вид, адрес, сайт, ссылки на карты.
// g — зал из OpenStreetMap. Он не подключён к FlexPass, поэтому ни загрузки, ни цены здесь нет.
import { googleMapsUrl, osmUrl, websiteOf } from "./mapLogic.js";

export function GymLinks({ g }) {
  const site = websiteOf(g);
  return (
    <div className="small map-links">
      {site && <a href={site.url} target="_blank" rel="noopener noreferrer">{site.label}</a>}
      <a href={googleMapsUrl(g)} target="_blank" rel="noopener noreferrer">Google Карты</a>
      <a href={osmUrl(g)} target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
    </div>
  );
}

export default function GymPopupCard({ g }) {
  return (
    <div className="map-card">
      <div>
        <b>{g.name}</b>
        <div className="muted small">{g.kind || "спортзал"}{g.address ? ` · ${g.address}` : ""}</div>
      </div>
      <span className="pill tiny">не подключён к FlexPass</span>
      <div className="muted small">
        {g.has_name ? "Название и адрес — из OpenStreetMap." : "В OpenStreetMap у этой точки нет названия."}
        {" "}Бронь — только в демо-залах на вкладке «Залы».
      </div>
      <GymLinks g={g} />
    </div>
  );
}
