// Список лучших залов под картой. top — уже отсортированные залы (nowInfo), onShow(id) — кнопка «На карте».
import { CLASS_NAMES, TYPE_NAMES } from "../../lib/config.js";
import { som, loadLevel, loadText } from "../../lib/format.js";
import LoadRing from "../LoadRing.jsx";
import { nameOf, kmText, whenText } from "./mapLogic.js";

export default function MapList({ top, days, onShow }) {
  return (
    <div id="mapList" className="stack">
      {top.map((x) => (
        <div key={x.gym.id} className="card map-row">
          <div className="ring-box"><LoadRing L={x.L} size={48} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{nameOf(x.gym)}</b>
            <div className="muted small">{TYPE_NAMES[x.gym.type]} · {CLASS_NAMES[x.gym.class]} · {kmText(x.km)}</div>
            <div className="small"><span className={`lvl-text ${loadLevel(x.L)}`}>{loadText(x.L)}</span> · {whenText(x, days)}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="accent" style={{ fontWeight: 800 }}>{x.price === null ? "мест нет" : som(x.price)}</div>
            <button className="btn ghost small" onClick={() => onShow(x.gym.id)}>На карте</button>
          </div>
        </div>
      ))}
    </div>
  );
}
