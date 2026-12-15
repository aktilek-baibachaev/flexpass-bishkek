// «Выплаты»: раз в неделю по отчёту (docs/SPEC.md §2.2 п.7) — таблица визитов недели, итоги и CSV.
// В пилоте клиент платит залу на месте — выплат от нас нет, раздел скрыт.
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { COMMISSION, LATE_KEPT, addDays, downloadCsv, payoutWeek } from "./logic.js";

export default function Payouts({ site, gym, statusOf }) {
  if (store.IS_PILOT) return <section className="card" id="secPayouts" hidden />;

  const w = payoutWeek(gym.id, site.today, statusOf);
  const n = (key) => w.rows.filter((r) => r.key === key).length;
  const extra = [n("no_show") && `не пришли: ${n("no_show")}`, n("late_cancel") && `поздние отмены: ${n("late_cancel")}`].filter(Boolean);

  return (
    <section className="card" id="secPayouts">
      <div className="section-head">
        <h2>Выплаты</h2>
        <button className="btn ghost small" id="csvBtn" disabled={!w.rows.length} onClick={() => downloadCsv(w, gym.id)}>Скачать отчёт CSV</button>
      </div>
      <p className="muted small" id="payoutPeriod">
        {`Неделя ${shortDate(w.from)}–${shortDate(w.to)} · выплата залу ${shortDate(addDays(w.to, 1))}`}
      </p>
      <p className="muted small" style={{ marginBottom: 12 }}>
        Клиент платит нам при брони, залу мы платим раз в неделю по этому отчёту.
        В отчёте визиты «пришёл», «не пришёл» и «поздняя отмена»: за неявку деньги клиенту не возвращаются, при поздней отмене удерживаем половину цены — зал получает свою долю от этих денег. В демо — без реальных денег.
      </p>
      <div id="payouts">
        {w.rows.length ? (
          <>
            <div className="table-wrap">
              <table className="metrics compact">
                <thead><tr><th>Код</th><th>Дата</th><th>Час</th><th>Сумма</th><th>Статус</th><th>Залу</th></tr></thead>
                <tbody>
                  {w.rows.map((r) => (
                    <tr key={r.code}>
                      <td>{r.code}</td><td>{shortDate(r.date)}</td><td>{hh(r.hour)}</td>
                      <td>{som(r.kept)}</td><td>{r.status}</td><td>{som(r.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {n("late_cancel") > 0 && (
              <p className="muted small" style={{ marginTop: 8 }}>{`Поздняя отмена: в сумму идёт удержанная часть цены брони (${LATE_KEPT}).`}</p>
            )}
          </>
        ) : (
          <p className="muted small">За эту неделю визитов пока нет: в отчёт попадают брони со статусом «пришёл», «не пришёл» и «поздняя отмена».</p>
        )}
        <div className="money-line">
          <span className="muted">{`Клиенты заплатили, визитов: ${w.rows.length}${extra.length ? ` (${extra.join(", ")})` : ""}`}</span>
          <b>{som(w.kept)}</b>
        </div>
        <div className="money-line"><span className="muted">{`Комиссия сервиса ${COMMISSION}%`}</span><b>{som(w.fee)}</b></div>
        <div className="money-line"><span>К выплате залу</span><b className="ok">{som(w.share)}</b></div>
      </div>
    </section>
  );
}
