// «Выплаты»: раз в неделю по отчёту (docs/SPEC.md §2.2 п.7) — таблица визитов недели, итоги и CSV.
// Сервер: отчёт CSV считает бэкенд, ниже — прошлые недели (выплачено) из базы.
// В пилоте клиент платит залу на месте — выплат от нас нет, раздел скрыт.
import { useEffect, useState } from "react";
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { COMMISSION, LATE_KEPT, addDays, downloadCsv, payoutWeek } from "./logic.js";

// Сервер: прошлые недели из таблицы payouts (закрытые недели) + текущая
function History({ gymId, version }) {
  const [weeks, setWeeks] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    store.payoutHistory(gymId).then((w) => alive && setWeeks(w), (err) => alive && setError(err.message));
    return () => { alive = false; };
  }, [gymId, version]);
  if (error) return <p className="warn small">{error}</p>;
  if (!weeks) return <p className="muted small">Загружаем прошлые недели…</p>;
  const past = weeks.filter((w) => w.status === "paid");
  if (!past.length) return <p className="muted small">Прошлых недель с визитами пока нет.</p>;
  return (
    <>
      <h3 style={{ margin: "16px 0 8px" }}>Прошлые недели</h3>
      <div className="table-wrap">
        <table className="metrics compact">
          <thead><tr><th>Неделя</th><th>Визитов</th><th>Клиенты заплатили</th><th>Комиссия</th><th>Залу</th><th>Статус</th></tr></thead>
          <tbody>
            {past.map((w) => (
              <tr key={w.from}>
                <td>{`${shortDate(w.from)}–${shortDate(w.to)}`}{w.is_synthetic ? " *" : ""}</td>
                <td>{w.visits}</td><td>{som(w.kept)}</td><td>{som(w.fee)}</td><td>{som(w.share)}</td>
                <td><span className="badge green">выплачено {shortDate(w.pay_date)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {past.some((w) => w.is_synthetic) && (
        <p className="muted small" style={{ marginTop: 8 }}>* Смоделировано: синтетическая история демо-зала, не реальные клиенты и не реальные деньги.</p>
      )}
    </>
  );
}

export default function Payouts({ site, gym, statusOf }) {
  const [csvError, setCsvError] = useState("");
  if (store.IS_PILOT) return <section className="card" id="secPayouts" hidden />;

  const w = payoutWeek(gym.id, site.today, statusOf);
  const n = (key) => w.rows.filter((r) => r.key === key).length;
  const extra = [n("no_show") && `не пришли: ${n("no_show")}`, n("late_cancel") && `поздние отмены: ${n("late_cancel")}`].filter(Boolean);
  const synthetic = w.rows.filter((r) => r.synthetic).length;

  async function csv() {
    setCsvError("");
    if (!store.IS_SERVER) return downloadCsv(w, gym.id);
    try {
      await store.downloadPayoutCsv(gym.id, w.from);
    } catch (err) {
      setCsvError(err.message);
    }
  }

  return (
    <section className="card" id="secPayouts">
      <div className="section-head">
        <h2>Выплаты</h2>
        <button className="btn ghost small" id="csvBtn" disabled={!w.rows.length} onClick={csv}>Скачать отчёт CSV</button>
      </div>
      {csvError && <p className="warn small">{csvError}</p>}
      <p className="muted small" id="payoutPeriod">
        {`Неделя ${shortDate(w.from)}–${shortDate(w.to)} · выплата залу ${shortDate(addDays(w.to, 1))}`}
      </p>
      <p className="muted small" style={{ marginBottom: 12 }}>
        Клиент платит нам при брони, залу мы платим раз в неделю по этому отчёту.
        В отчёте визиты «пришёл», «не пришёл» и «поздняя отмена»: при неявке и при поздней отмене клиенту возвращается половина цены, вторая половина делится как за визит — зал получает свою долю. В демо — без реальных денег.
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
                      <td>{r.code}{r.synthetic ? " *" : ""}</td><td>{shortDate(r.date)}</td><td>{hh(r.hour)}</td>
                      <td>{som(r.kept)}</td><td>{r.status}</td><td>{som(r.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {n("late_cancel") > 0 && (
              <p className="muted small" style={{ marginTop: 8 }}>{`Поздняя отмена: в сумму идёт удержанная часть цены брони (${LATE_KEPT}).`}</p>
            )}
            {synthetic > 0 && (
              <p className="muted small" style={{ marginTop: 8 }}>{`* Смоделировано: ${synthetic} из ${w.rows.length} строк — синтетическая история демо-зала.`}</p>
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
        {store.IS_SERVER && <History gymId={gym.id} version={w.rows.length} />}
      </div>
    </section>
  );
}
