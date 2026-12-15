// «Мои визиты»: правило отмены, брони (новые сверху), статус, QR и «Отменить» до начала часа брони.
// «Не пришёл» не хранится, а вычисляется (store.statusOf): бронь ещё «ожидает», а её час уже прошёл.
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { STATUS, CANCEL_RULE, PILOT_CANCEL_RULE, visitNote } from "./logic.js";

function Visit({ page, b, onQr, onCancel }) {
  const gym = page.gymById(b.gym_id);
  const status = store.statusOf(b, page.site.today, page.clock.hour);
  const [label, color] = STATUS[status];
  // «Отменить» есть до начала часа брони; сколько вернётся — в пометке и в окне подтверждения
  const left = page.minutesUntil(b);
  const canCancel = status === "pending" && left > 0;
  const note = visitNote(b, status, left);
  return (
    <div className="card visit">
      <div>
        <b className="num">{b.code}</b> · {gym ? gym.name : b.gym_id}
        <div className="muted small num">
          {page.dayWord(b.date)} {shortDate(b.date)}, {hh(b.hour)} · {som(b.price)} ({store.IS_PILOT ? "оплата на месте" : "цена брони"})
        </div>
        {note && <div className="muted small">{note}</div>}
      </div>
      <div className="actions">
        <span className={`badge ${color}`}>{label}</span>
        {status === "pending" && <button className="btn ghost small" data-qr={b.code} onClick={() => onQr(b)}>QR</button>}
        {canCancel && <button className="btn ghost small" data-cancel={b.code} onClick={() => onCancel(b.code)}>Отменить</button>}
      </div>
    </div>
  );
}

export default function Visits({ page, onQr, onCancel }) {
  const list = store.myBookings().slice().reverse();
  return (
    <section className="section">
      <h2>Мои визиты</h2>
      <p className="section-note" id="visitsNote">{store.IS_PILOT ? PILOT_CANCEL_RULE : CANCEL_RULE}</p>
      <div id="visits" className="stack">
        {list.length
          ? list.map((b) => <Visit key={b.code} page={page} b={b} onQr={onQr} onCancel={onCancel} />)
          : <p className="muted">Пока визитов нет. Выберите зал и час во вкладке «Залы».</p>}
      </div>
    </section>
  );
}
