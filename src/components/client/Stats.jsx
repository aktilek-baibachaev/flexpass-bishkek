// Экран «Статистика» (docs/SCALE.md, часть F), всё по прогнозу AI: тепловая карта всех залов,
// самые свободные окна недели («Выбрать» открывает окно зала), самые свободные дни, загрузка по районам.
import Heatmap from "../Heatmap.jsx";
import * as store from "../../lib/store.js";
import { HOURS } from "../../lib/config.js";
import { som, pct, hh, shortDate, weekday, loadLevel, loadText } from "../../lib/format.js";

// Строка «подпись — полоска — %»; цвет полоски как у колец загрузки
function BarRow({ label, L }) {
  return (
    <div className="bar-row">
      <span>{label}</span>
      <span className="bar"><i className={loadLevel(L)} style={{ width: `${Math.round(L * 100)}%` }} /></span>
      <b className="num">{pct(L)}</b>
    </div>
  );
}

export default function Stats({ page, onOpen }) {
  const { site } = page;
  const days = page.weekDays();
  const windows = page.freeWindows(days);
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

  // Дни — от самого свободного к самому загруженному
  const dayRows = days.map((d) => ({ d, L: page.dayLoad(d) })).sort((a, b) => a.L - b.L);
  // Районы — средняя загрузка их залов за неделю
  const districts = new Map();
  for (const g of site.gyms) districts.set(g.district, [...(districts.get(g.district) || []), g]);
  const districtRows = [...districts].map(([name, gyms]) => ({
    name, L: avg(gyms.flatMap((g) => days.flatMap((d) => site.forecast.gyms[g.id][d].load_pred))),
  })).sort((a, b) => a.L - b.L);

  const note = store.IS_PILOT
    ? `Прогноз AI по ${site.gyms.length} залам пилота на ${days.length} дней. Своей истории у залов пилота пока нет — прогноз по похожим демо-залам (синтетические данные).`
    : `Прогноз AI по всем ${site.gyms.length} демо-залам на ${days.length} дней (синтетические данные). Чем меньше число, тем свободнее.`;

  return (
    <section className="section" id="stats" aria-labelledby="statsTitle">
      <div className="section-head"><h2 id="statsTitle">Статистика</h2><span className="pill lime tiny">прогноз AI</span></div>
      <p className="section-note" id="statsNote">{note}</p>
      <div className="stats-grid">
        <div className="card wide">
          <h3>Где свободнее: дни × часы</h3>
          <Heatmap id="statsHeat" style={{ marginTop: 12 }} days={days} hours={HOURS} predsOf={(d) => HOURS.map((_, i) => page.avgLoad(d, i))} />
          <p className="muted small" style={{ marginTop: 8 }}>Числа — средняя загрузка всех залов в %, прогноз AI. Зелёный — свободно, красный — час пик.</p>
        </div>
        <div className="card wide">
          <h3>Самые свободные окна на этой неделе</h3>
          <p className="muted small">До 5 окон. Окно — 2 часа подряд, оба ещё можно купить; не больше одного окна на зал и на день. Прогноз AI.</p>
          <ol className="best-list" id="statsWindows">
            {windows.length ? windows.map((x) => (
              <li key={`${x.gym.id}|${x.day}`}>
                <span>
                  <b>{weekday(x.day)} {shortDate(x.day)}, {hh(x.hour)} и {hh(x.hour + 1)}</b> · {x.gym.name}<br />
                  <span className="muted small">{x.gym.district} · от {som(x.price)} ·</span>{" "}
                  <span className={`lvl-text ${loadLevel(x.L)} small`}>≈ {loadText(x.L)}</span>
                </span>
                {page.canBook(x.day)
                  ? <button className="btn ghost small" data-open={x.gym.id} data-open-day={x.day} data-open-hour={x.hour}
                      onClick={() => onOpen(x.gym.id, x.day, x.hour)}>Выбрать</button>
                  : <span className="muted small">бронь откроется накануне</span>}
              </li>
            )) : <li className="muted">На этой неделе свободных часов нет.</li>}
          </ol>
        </div>
        <div className="card">
          <h3>Самые свободные дни</h3>
          <p className="muted small">Средняя загрузка всех залов за день, прогноз AI.</p>
          <div className="bars" id="statsDays">
            {dayRows.map((x) => <BarRow key={x.d} label={`${weekday(x.d)} ${shortDate(x.d)}`} L={x.L} />)}
          </div>
        </div>
        <div className="card">
          <h3>Загрузка по районам</h3>
          <p className="muted small">Средняя загрузка залов района за неделю, прогноз AI.</p>
          <div className="bars" id="statsDistricts">
            {districtRows.map((x) => <BarRow key={x.name} label={x.name} L={x.L} />)}
          </div>
        </div>
      </div>
    </section>
  );
}
