// «Прогноз и факт на тесте»: пилюли-переключатель зала и график последней недели теста.
//   gyms — залы из gyms.json; testWeek — test_week.json ({ g1: { timestamps, pred, actual, baseline_week }, … })
import { useState } from "react";
import ForecastChart from "./ForecastChart.jsx";

// Загрузка 0…1 → проценты на графике (пропуск оставляем пустым)
const toPct = (a) => a.map((v) => (v == null ? null : Math.round(v * 100)));

export default function TestForecast({ gyms, testWeek }) {
  const shown = gyms.filter((g) => testWeek[g.id]); // только залы, у которых есть тестовая неделя
  const [selected, setSelected] = useState(shown[0].id);
  const t = testWeek[selected];
  return (
    <section className="card">
      <h2>Прогноз и факт на тесте</h2>
      <div className="pick" id="testGym" role="group" aria-label="Зал">
        {shown.map((g) => (
          <button key={g.id} className={g.id === selected ? "pill active" : "pill"} onClick={() => setSelected(g.id)}>
            {g.name}
          </button>
        ))}
      </div>
      <ForecastChart id="testChart" timestamps={t.timestamps}
        pred={toPct(t.pred)} actual={toPct(t.actual)} baselineWeek={toPct(t.baseline_week)}
        dayHour="07" y={{ min: 0, max: 100, ticks: { callback: (v) => `${v}%` } }} />
      <p className="muted small" style={{ marginTop: 8 }}>Последняя неделя теста. Модель эти дни не видела при обучении.</p>
    </section>
  );
}
