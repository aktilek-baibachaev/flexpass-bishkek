// Список залов под картой. list — уже отфильтрованные и отсортированные залы, onShow(osm_id) — кнопка «На карте».
import { GymLinks } from "./GymPopupCard.jsx";

export default function MapList({ list, onShow }) {
  return (
    <div id="mapList" className="stack">
      {list.map((g) => (
        <div key={g.osm_id} className="card map-row">
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{g.name}</b>
            <div className="muted small">{g.kind || "спортзал"}{g.address ? ` · ${g.address}` : ""}</div>
            <GymLinks g={g} />
          </div>
          <button className="btn ghost small" onClick={() => onShow(g.osm_id)}>На карте</button>
        </div>
      ))}
    </div>
  );
}
