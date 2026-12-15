// Слева: выбор зала и меню разделов. На ноутбуке — узкое меню слева, на телефоне — вкладки сверху.
//   onSelect(id) — выбрали другой зал в списке.
import { useState } from "react";
import * as store from "../../lib/store.js";

const SECTIONS = [
  ["secOverview", "Обзор"], ["secWeek", "Неделя"], ["secBookings", "Брони"],
  ["secPrices", "Цены и места"], ["secMoney", "Деньги"], ["secPayouts", "Выплаты"],
];

export default function SideNav({ gyms, gymId, onSelect }) {
  const [active, setActive] = useState("secOverview");

  // Прокрутка к разделу (не через #, потому что # в адресе — это маршрут страницы)
  function go(id) {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const options = gyms.map((g) => <option key={g.id} value={g.id}>{`${g.name} · ${g.district}`}</option>);
  return (
    <aside className="side">
      <label>Ваш зал <select id="gymSelect" value={gymId} onChange={(e) => onSelect(e.target.value)}>{options}</select></label>
      <nav className="side-nav" aria-label="Разделы">
        {SECTIONS.map(([id, text]) => {
          const payouts = id === "secPayouts"; // в пилоте выплат от нас нет — пункт скрыт
          return (
            <button key={id} className={`pill${active === id ? " active" : ""}`} data-goto={id} onClick={() => go(id)}
              id={payouts ? "navPayouts" : undefined} hidden={payouts && store.IS_PILOT}>
              {text}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
