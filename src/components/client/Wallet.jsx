// Верх вкладок «Залы» и «Профиль», как в мобильном банке: «Привет!», карточка баланса и круглые быстрые кнопки.
// В пилоте баланса и тарифов нет (оплата на месте): кнопок «Пополнить» и «Тарифы» тоже нет.
import { Link } from "react-router-dom";
import Icon from "../Icon.jsx";
import * as store from "../../lib/store.js";
import { TOP_UP } from "../../lib/config.js";
import { som, plural } from "../../lib/format.js";
import { currentTariff } from "./logic.js";

const DEMO_NOTE = "Демо: «Пополнить» добавляет 1 000 сом без оплаты. Цена визита зависит от загрузки зала: пустой зал — дешевле, час пик — дороже. Цена фиксируется в момент брони.";
const PILOT_NOTE = "Пилот: бронь через сайт, платите залу на месте по цене брони. Цена зависит от загрузки зала и фиксируется в момент брони.";

// «≈ N визитов днём»: баланс делим на среднюю цену 11–17 в залах тарифа
function visitsLeftText(page, tariff) {
  const n = Math.floor(store.balance() / page.avgDayPrice(tariff.classes));
  return Number.isFinite(n) ? `≈ ${n} ${plural(n, ["визит", "визита", "визитов"])} днём` : "";
}

export default function Wallet({ page }) {
  const pilot = store.IS_PILOT;
  const tariff = currentTariff();
  return (
    <>
      <h1 className="hello-title">Привет!</h1>
      <section className="home-top">
        <div className="card wallet">
          <div className="muted small" id="balanceLabel">{pilot ? "Пилот FlexPass" : "Ваш баланс"}</div>
          <div className="balance" id="balance">{pilot ? "Оплата на месте" : som(store.balance())}</div>
          <div className="wallet-meta">
            <span className="pill lime" id="tariffName">{pilot ? "Все залы пилота" : `Тариф: ${tariff.name}`}</span>
            <span className="small" id="visitsLeft">{pilot ? "" : visitsLeftText(page, tariff)}</span>
          </div>
        </div>
        <nav className="quick" aria-label="Быстрые действия">
          {!pilot && (
            <button id="topUp" className="quick-btn main" onClick={() => store.topUp(TOP_UP)}>
              <Icon name="plus" />Пополнить
            </button>
          )}
          {!pilot && <Link className="quick-btn" to="/profile"><Icon name="layers" />Тарифы</Link>}
          <Link className="quick-btn" to="/stats"><Icon name="chart" />Статистика</Link>
          <Link className="quick-btn" to="/map"><Icon name="map" />Карта</Link>
        </nav>
      </section>
      <p className="section-note" style={{ marginTop: 8 }} id="helloNote">{pilot ? PILOT_NOTE : DEMO_NOTE}</p>
    </>
  );
}
