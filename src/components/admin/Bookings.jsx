// Брони на сегодня и завтра + отметка «Пришёл» по коду брони (или кнопкой в строке).
//   statusOf(b) — статус с учётом «не пришёл»; pinRequired() — true, если в пилоте нет PIN.
import { useRef, useState } from "react";
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { STATUS, COMMISSION, normalizeCode } from "./logic.js";

export default function Bookings({ site, gym, statusOf, pinRequired }) {
  const inputRef = useRef(null);       // поле «Код брони»
  const [msg, setMsg] = useState(null); // { text, cls } — ответ на «Пришёл»
  const say = (text, cls) => setMsg({ text, cls });

  const dayWord = (day) => (day === site.today ? "сегодня" : day === site.tomorrow ? "завтра" : shortDate(day));

  async function checkIn(rawCode) {
    const code = normalizeCode(rawCode);
    if (pinRequired()) return;
    let b = store.bookings().find((x) => x.code === code);
    if (!b && (store.IS_PILOT || store.IS_SERVER)) { // бронь могли сделать только что — перечитываем сервер
      await store.refresh();
      b = store.bookings().find((x) => x.code === code);
    }
    if (!b) return say(`Бронь ${code} не найдена.`, "warn");
    if (b.gym_id !== gym.id) return say(`Бронь ${code} — в другой зал (${site.gyms.find((g) => g.id === b.gym_id)?.name || b.gym_id}).`, "warn");
    if (b.status === "arrived") return say(`${code} уже отмечен.`, "warn");
    if (store.isCancelled(b)) return say(`${code} отменена клиентом${b.status === "late_cancel" ? " (поздняя отмена)" : ""}.`, "warn");
    if (statusOf(b) === "no_show") return say(`${code}: час брони уже прошёл — это неявка («не пришёл»).`, "warn");
    let visit;
    try {
      visit = await store.checkIn(code);
    } catch (err) {
      return say(err.message, "warn");
    }
    inputRef.current.value = "";
    if (store.IS_PILOT) return say(`${code}: клиент пришёл. Возьмите оплату на месте: ${som(visit.price)} (цена брони).`, "ok");
    // Зал получает цену из брони (она зафиксирована в момент брони), минус комиссия
    say(`${code}: клиент пришёл. Вы получаете ${som(visit.share)} (цена брони ${som(visit.price)} минус комиссия ${COMMISSION}%).`, "ok");
  }

  function submit(e) {
    e.preventDefault();
    checkIn(inputRef.current.value);
  }

  const list = store.bookings()
    .filter((b) => b.gym_id === gym.id && (b.date === site.today || b.date === site.tomorrow))
    .sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);

  return (
    <section className="card" id="secBookings">
      <h2>Брони</h2>
      <p className="muted small">Клиент показывает QR или код брони — введите код и нажмите «Пришёл».</p>
      <form id="checkinForm" className="row" style={{ margin: "8px 0" }} onSubmit={submit}>
        <input id="codeInput" ref={inputRef} placeholder="Код брони, например FP-7KQ2" autoComplete="off" aria-label="Код брони" />
        <button className="btn" type="submit">Пришёл</button>
      </form>
      <div id="checkinMsg" className="small">{msg && <span className={msg.cls}>{msg.text}</span>}</div>
      <div id="bookingList">
        {list.length ? list.map((b) => {
          const status = statusOf(b);
          const [label, color] = STATUS[status];
          return (
            <div className="booking-row" key={b.code}>
              <b>{b.code}</b><span>{`${dayWord(b.date)} ${hh(b.hour)}`}</span><span>{som(b.price)}</span>
              <span><span className={`badge ${color}`}>{label}</span></span>
              {status === "pending"
                ? <button className="btn small" data-checkin={b.code} onClick={() => checkIn(b.code)}>Пришёл</button>
                : <span></span>}
            </div>
          );
        }) : <p className="muted small">Броней на сегодня и завтра пока нет.</p>}
      </div>
    </section>
  );
}
