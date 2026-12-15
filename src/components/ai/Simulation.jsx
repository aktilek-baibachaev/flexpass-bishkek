// «Симуляция»: условные клиенты (не пользователи и не данные) в двух сценариях —
// разовый визит по одной цене весь день (как сегодня) и наша цена по загрузке.
//   s — simulation.json (делает model/simulate_market.py)
import { pct, som } from "../../lib/format.js";
import Kpi from "./Kpi.jsx";
import { thousands, percentChange } from "./aiFormat.js";

// Таблица по группам условных клиентов: слева разовая цена, справа наша цена по загрузке
function Groups({ s }) {
  return (
    <>
      <h3 style={{ marginTop: 16 }}>Кто эти условные клиенты</h3>
      <div className="table-wrap">
        <table className="metrics compact">
          <thead><tr><th>Группа</th><th>Людей</th><th>Визитов</th><th>Днём 11–17</th></tr></thead>
          <tbody>
            {s.groups.map((g, i) => {
              const f = s.fixed.by_group[i], d = s.dynamic.by_group[i];
              return (
                <tr key={g.name}>
                  <td>{g.name}</td>
                  <td className="num">{thousands(g.n_clients)}</td>
                  <td className="num">{thousands(f.visits)} → <b>{thousands(d.visits)}</b></td>
                  <td className="num">{pct(f.share_day_11_17)} → <b>{pct(d.share_day_11_17)}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">Слева — разовая цена, справа — наша цена по загрузке. Группы и их привычки — наши предположения.</p>
    </>
  );
}

export default function Simulation({ s }) {
  const f = s.fixed;    // разовый визит по одной цене весь день (как сегодня)
  const d = s.dynamic;  // наша цена по загрузке
  const peakDiff = Math.round((d.mean_load_peak_18_21 - f.mean_load_peak_18_21) * 100);
  const peakText = Math.abs(peakDiff) < 2
    ? `Час пик почти не меняется (${pct(d.mean_load_peak_18_21)} против ${pct(f.mean_load_peak_18_21)}): наших клиентов мало по сравнению с обычными посетителями зала.`
    : `Средняя загрузка 18:00–21:00 ${peakDiff < 0 ? "ниже" : "выше"} на ${Math.abs(peakDiff)} п.п.`;
  const visitsDiff = Math.abs(Math.round((d.visits / f.visits - 1) * 100));
  const middle = s.extra_vs_middle_share; // выручка против одной цены посередине между мин. и макс.
  const middleWord = middle < 0 ? "ниже" : "выше";
  const middlePct = Math.abs(Math.round(middle * 100));
  return (
    <>
      <div className="section-head">
        <h2>Симуляция</h2><span className="source-pill synthetic">условные клиенты</span>
      </div>
      <p>
        <b>Условные клиенты, параметры — наши предположения, уточняем по интервью.</b> {thousands(s.n_clients)} условных
        клиентов, {s.days} дней, {s.n_gyms} залов со страницы «Карта». Одни и те же люди в двух сценариях: разовый визит
        по одной цене весь день (как сегодня) и наша цена по загрузке.
      </p>
      <div className="kpis even" style={{ margin: "16px 0" }}>
        <Kpi label="Визиты 11:00–17:00" value={pct(d.share_day_11_17)} lime
          sub={`всех визитов; при разовой цене ${pct(f.share_day_11_17)}`} />
        <Kpi label="Загрузка 18:00–21:00" value={pct(d.mean_load_peak_18_21)}
          sub={`в среднем; при разовой цене ${pct(f.mean_load_peak_18_21)}`} />
        <Kpi label="Средняя цена визита" value={som(d.avg_price)} sub={`при разовой цене ${som(f.avg_price)}`} />
        <Kpi label="Выручка залов" value={percentChange(s.extra_gym_revenue_share)}
          sub={`${s.extra_gym_revenue < 0 ? "−" : "+"}${som(Math.abs(s.extra_gym_revenue))} за ${s.days} дней, после нашей комиссии`} />
      </div>
      <p>
        Визитов {d.visits >= f.visits ? "больше" : "меньше"} на {visitsDiff}% ({thousands(d.visits)} против {thousands(f.visits)}):
        в пустые часы цена ниже, и приходят те, кто не платит за разовый визит. {peakText} Если сравнивать не с разовой
        ценой, а с одной ценой посередине между минимальной и максимальной, выручка залов {middleWord} на {middlePct}%:
        результат зависит от предположений.
      </p>
      {s.groups && <Groups s={s} />}
      <details className="muted small" style={{ marginTop: 12 }}>
        <summary>Какие предположения</summary>
        <ul>{s.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        <p>Скрипт model/simulate_market.py, seed {s.seed}. Это не пользователи и не данные.</p>
      </details>
    </>
  );
}
