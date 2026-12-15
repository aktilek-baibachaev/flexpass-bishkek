// «Все метрики»: MAE модели и двух простых методов, за все часы и днём 11:00–17:00.
//   m — metrics.json
import { pp, period } from "./aiFormat.js";

export default function MetricsTable({ m }) {
  // [метод, MAE все часы, MAE днём, лучший?]
  const rows = [
    ["Модель (LightGBM)", m.mae_model_pp, m.mae_model_day_pp, true],
    ["Тот же час неделю назад", m.mae_baseline_week_pp, m.mae_baseline_week_day_pp],
    ["Среднее того же часа за 4 недели", m.mae_baseline_4w_pp, m.mae_baseline_4w_day_pp],
  ];
  return (
    <section className="card section">
      <h2>Все метрики</h2>
      <div className="table-wrap">
        <table className="metrics" id="metricsTable">
          <thead><tr><th>Метод</th><th>MAE, все часы</th><th>MAE 11:00–17:00</th></tr></thead>
          <tbody>
            {rows.map(([name, all, day, best]) => (
              <tr key={name} className={best ? "best" : undefined}>
                {/* нет числа в файле — прочерк */}
                <td>{name}</td><td>{pp(all)}</td><td>{day == null ? "—" : pp(day)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" id="metricsNote" style={{ marginTop: 8 }}>
        MAE — средняя ошибка в процентных пунктах загрузки: прогноз 40%, факт 45% → ошибка 5 п.п.
        Тест: {period(m.test_period)}, {m.n_test_hours.toLocaleString("ru-RU")} зало-часов, разбиение по времени (модель
        учится на прошлом, проверяется на будущем). Часов с ошибкой меньше 10 п.п.: {Math.round(m.share_hours_err_lt_10pp * 100)}%.
      </p>
    </section>
  );
}
