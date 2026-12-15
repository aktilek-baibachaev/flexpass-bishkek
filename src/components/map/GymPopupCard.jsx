// Карточка зала во всплывающем окне на карте. x — зал с загрузкой «сейчас» (nowInfo из mapLogic.js).
import { CLASS_NAMES, TYPE_NAMES } from "../../lib/config.js";
import { som, loadLevel, loadText } from "../../lib/format.js";
import LoadRing from "../LoadRing.jsx";
import { isPartner, nameOf, kmText, whenText } from "./mapLogic.js";

export default function GymPopupCard({ x, days }) {
  const g = x.gym;
  return (
    <div className="map-card">
      <div className="gym-top">
        <div>
          <b>{nameOf(g)}</b>
          {isPartner(g) && <>{" "}<span className="pill lime tiny">партнёр</span></>}
          <div className="muted small">{TYPE_NAMES[g.type]} · {CLASS_NAMES[g.class]} · {kmText(x.km)}</div>
        </div>
        <div className="ring-box"><LoadRing L={x.L} size={56} /></div>
      </div>
      <div className={`lvl-text ${loadLevel(x.L)} small`}>{whenText(x, days)}: {loadText(x.L)} (прогноз AI)</div>
      <div>
        <span className="accent" style={{ fontWeight: 800, fontSize: 20 }}>{x.price === null ? "мест нет" : som(x.price)}</span>
        <span className="muted small"> · в этом зале {g.price_min}–{g.price_max} сом</span>
      </div>
      <div className="muted small">
        {isPartner(g)
          ? "Партнёр пилота. Загрузка и цена здесь — прогноз AI (смоделировано), бронь — на странице «Клиент»."
          : "Смоделировано. Не наш партнёр, бронь недоступна."}
      </div>
    </div>
  );
}
