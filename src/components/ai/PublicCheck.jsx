// «Проверка на реальных данных»: тот же метод на открытом датасете студенческого спортзала в США
// (это не Бишкек — проверяем, что метод работает на настоящем поведении людей).
//   p — metrics_public.json; t — test_public.json (последняя неделя теста, людей в зале)
import { shortDate } from "../../lib/format.js";
import Kpi from "./Kpi.jsx";
import ForecastChart from "./ForecastChart.jsx";
import { pp, num, period } from "./aiFormat.js";

// Ячейка таблицы: «5,5 чел. · 4,9 п.п.»; key — model, baseline_week или baseline_4w
const cell = (f, key) => `${num(f[`mae_${key}_people`])} чел. · ${pp(f[`mae_${key}_pp`])}`;

// Строка таблицы: одно окно теста (4 недели)
function WindowRow({ name, f }) {
  return (
    <tr>
      <td>{name}<div className="muted small">{period(f.test_period)}, {f.n_test_hours} ч.</div></td>
      <td className="ok">{cell(f, "model")}</td>
      <td>{cell(f, "baseline_week")}</td>
      <td>{cell(f, "baseline_4w")}</td>
    </tr>
  );
}

export default function PublicCheck({ p, t }) {
  const better = Math.round((1 - p.mae_model_people / p.mae_baseline_week_people) * 100);
  return (
    <>
      <div className="section-head">
        <h2>Проверка на реальных данных</h2><span className="source-pill real">реальные · открытые</span>
      </div>
      <p>
        <b>Это не Бишкек: открытые данные студенческого спортзала в США.</b> Проверяем, что метод работает на настоящем
        поведении людей. Для Бишкека нужны данные залов — пилот.
      </p>
      <div className="kpis even" style={{ margin: "16px 0" }}>
        <Kpi label="Ошибка модели" value={`${num(p.mae_model_people)} чел.`} sub={`${pp(p.mae_model_pp)} от «полного зала»`} lime />
        <Kpi label="«Неделю назад»" value={`${num(p.mae_baseline_week_people)} чел.`} sub={pp(p.mae_baseline_week_pp)} />
        <Kpi label="«Среднее за 4 недели»" value={`${num(p.mae_baseline_4w_people)} чел.`} sub={pp(p.mae_baseline_4w_pp)} />
        <Kpi label="Модель точнее на" value={`${better}%`} sub="чем «неделю назад»" />
      </div>
      <div className="table-wrap">
        <table className="metrics">
          <thead><tr><th>Окно теста (4 недели)</th><th>Модель</th><th>Неделю назад</th><th>Среднее за 4 недели</th></tr></thead>
          <tbody>
            <WindowRow name="Последние 4 недели данных: конец семестра и каникулы" f={p} />
            <WindowRow name="Обычный семестр (дополнительная проверка)" f={p.extra_check} />
          </tbody>
        </table>
      </div>
      <h3 style={{ margin: "24px 0 8px" }}>Последняя неделя теста: прогноз и факт, людей в зале</h3>
      <ForecastChart id="publicChart" timestamps={t.timestamps} pred={t.pred} actual={t.actual} baselineWeek={t.baseline_week}
        dayHour="12" y={{ min: 0, title: { display: true, text: "людей" } }} />
      <p className="muted small" style={{ marginTop: 12 }}>
        Датасет: <a href={p.url} target="_blank" rel="noopener">{p.dataset}, OpenML {p.openml_id}</a>, лицензия: {p.license}.
        Число людей примерно каждые 10 минут → среднее за час, часы 06–23.
        Данные до {shortDate(p.data_last_day)}.{p.data_last_day.slice(0, 4)} (дальше сбор прерывался).
        Разбиение по времени: обучение {period(p.train_period)}, валидация {period(p.val_period)}, тест {period(p.test_period)}.
        П.п. — от самого загруженного часа за год ({Math.round(p.max_people_year)} чел.). Метод и признаки те же, что у нас.
      </p>
    </>
  );
}
