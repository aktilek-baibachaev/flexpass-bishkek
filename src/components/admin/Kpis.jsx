// Три карточки KPI: «Броней сегодня», «Доход сегодня», «Доход за месяц».
//   today, month — визиты для денег (moneyVisits из logic.js) за сегодня и за месяц.
import * as store from "../../lib/store.js";
import { som } from "../../lib/format.js";
import { extraText, sum } from "./logic.js";

export default function Kpis({ site, gym, statusOf, today, month }) {
  // Брони на сегодня без отменённых
  const bookings = store.bookings().filter((b) => b.gym_id === gym.id && b.date === site.today && !store.isCancelled(b));
  const count = (s) => bookings.filter((b) => statusOf(b) === s).length;
  const bookingsSub = `пришли: ${count("arrived")}, ждём: ${count("pending")}`
    + (count("no_show") ? `, не пришли: ${count("no_show")}` : "");

  let monthSub = `визитов: ${month.length}${extraText(month)}`;
  if (store.IS_PILOT) monthSub += " · в пилоте — с сегодняшнего дня";

  return (
    <>
      <div className="card kpi">
        <div className="label">Броней сегодня</div>
        <div className="value" id="kpiBookings">{bookings.length}</div>
        <div className="muted small" id="kpiBookingsSub">{bookingsSub}</div>
      </div>
      <div className="card kpi">
        <div className="label">Доход сегодня</div>
        <div className="value lime" id="kpiToday">{som(sum(today, "share"))}</div>
        <div className="muted small" id="kpiTodaySub">{`визитов: ${today.length}${extraText(today)}`}</div>
      </div>
      <div className="card kpi">
        <div className="label">Доход за месяц</div>
        <div className="value" id="kpiMonth">{som(sum(month, "share"))}</div>
        <div className="muted small" id="kpiMonthSub">{monthSub}</div>
      </div>
    </>
  );
}
