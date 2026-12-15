// «Лучшие часы недели» в окне зала: тепловая карта день × час из прогноза AI и 3 самых свободных окна.
// «Выбрать» ставит этот день и час в окне зала (бронировать можно только сегодня и завтра).
import Heatmap from "../Heatmap.jsx";
import { HOURS } from "../../lib/config.js";
import { hh, shortDate, weekday, loadLevel, loadText } from "../../lib/format.js";

export default function BestWeek({ page, gym, closed, onPick }) {
  const { site } = page;
  const days = page.weekDays();
  const windows = page.bestWindows(gym, days, closed);
  const marked = new Set(windows.flatMap((w) => [`${w.day}|${w.hour}`, `${w.day}|${w.hour + 1}`]));
  return (
    <div id="mBest">
      <div className="section-head" style={{ marginTop: 20 }}><h4>Лучшие часы недели</h4><span className="pill lime tiny">прогноз AI</span></div>
      <Heatmap mini days={days} hours={HOURS} predsOf={(d) => site.forecast.gyms[gym.id][d].load_pred}
        closedHours={closed} marked={marked} />
      <p className="muted small" style={{ marginTop: 6 }}>Числа — загрузка в % по прогнозу AI. Обведены 3 самых свободных окна, серые — часы, закрытые залом.</p>
      {windows.length > 0 && (
        <ol className="best-list">
          {windows.map((w) => (
            <li key={w.day}>
              <span>
                <b>{weekday(w.day)} {shortDate(w.day)}, {hh(w.hour)} и {hh(w.hour + 1)}</b> · <span className={`lvl-text ${loadLevel(w.L)}`}>≈ {loadText(w.L)}</span>
              </span>
              {page.canBook(w.day)
                ? <button className="btn ghost small" data-best-day={w.day} data-best-hour={w.hour}
                    onClick={() => onPick(w.day, w.hour)}>Выбрать</button>
                : <span className="muted small">бронь откроется накануне</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
