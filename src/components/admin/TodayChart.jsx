// График «Сегодня по часам»: прогноз AI (линия), факт за прошедшие часы и брони наших клиентов (столбики).
import { Chart } from "react-chartjs-2";
import { HOURS } from "../../lib/config.js";
import * as store from "../../lib/store.js";
import { COLORS } from "../../lib/format.js";
import { applyChartTheme } from "../../lib/chartTheme.js";
import { useTheme } from "../../hooks/useTheme.js";

export default function TodayChart({ site, gym, clock, settings }) {
  const theme = useTheme();
  applyChartTheme(); // цвета текущей темы для осей и подсказок

  const day = site.forecast.gyms[gym.id][site.today];
  const actual = day.load_actual_sofar || [];
  const booked = HOURS.map((h) => store.bookings().filter((b) =>
    b.gym_id === gym.id && b.date === site.today && b.hour === h && !store.isCancelled(b)).length);

  const data = {
    labels: HOURS.map(String),
    datasets: [
      { type: "line", label: "Прогноз AI, %", data: day.load_pred.map((v) => Math.round(v * 100)),
        borderColor: COLORS.accent, borderWidth: 2.5, pointRadius: 0, tension: 0.3, yAxisID: "yLoad", order: 0 },
      // Факт — только за прошедшие часы; в пилоте факта нет (прогноз взят у похожего демо-зала)
      { label: "Факт, %", data: HOURS.map((h, i) => (!store.IS_PILOT && h < clock.hour && actual[i] != null ? Math.round(actual[i] * 100) : null)),
        backgroundColor: COLORS.muted + "99", borderRadius: 4, yAxisID: "yLoad", order: 1 },
      { label: "Брони наших клиентов", data: booked, backgroundColor: COLORS.text, borderRadius: 4, yAxisID: "yBook", order: 2 },
    ],
  };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false } },
      yLoad: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } },
      yBook: { position: "right", min: 0, suggestedMax: settings.max_our_per_hour,
        ticks: { stepSize: 1 }, grid: { drawOnChartArea: false } },
    },
  };

  return (
    <section className="card">
      <h2>Сегодня по часам</h2>
      {/* key={theme}: сменилась тема — график создаётся заново с новыми цветами */}
      <div className="chart-box"><Chart key={theme} id="aChart" type="bar" data={data} options={options} /></div>
      <div className="legend">
        <span><i className="sw-accent"></i>прогноз AI</span>
        {/* факта посещений в пилоте пока нет */}
        <span id="factLegend" hidden={store.IS_PILOT}><i className="sw-muted"></i>факт до текущего часа</span>
        <span><i className="sw-text"></i>брони наших клиентов (шт., правая ось)</span>
      </div>
    </section>
  );
}
