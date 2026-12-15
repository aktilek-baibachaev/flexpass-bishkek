// «AI советует»: 3 лучших часа на ближайшие 24 часа (дешевле и меньше людей) с учётом тарифа и фильтров.
// «Забронировать» открывает окно зала сразу на этом дне и часе.
import { TYPE_NAMES } from "../../lib/config.js";
import { som, hh, loadLevel, loadText } from "../../lib/format.js";

export default function Advice({ page, filters, onOpen }) {
  const list = page.adviceOptions(filters);
  return (
    <section id="advice" className="card advice">
      <div className="section-head"><h2>AI советует</h2><span className="pill lime tiny">прогноз AI</span></div>
      <p className="muted small">Лучший час каждого зала на ближайшие 24 часа: дешевле и меньше людей. Учитываем ваш тариф и фильтры.</p>
      {list.length ? (
        <div className="advice-list">
          {list.map((x) => (
            <div className="advice-item" key={x.gym.id}>
              <div>
                <div className="when">{x.day === page.site.today ? "Сегодня" : "Завтра"} {hh(x.hour)} · {x.gym.name}</div>
                <div className="small muted">{x.gym.district} · {TYPE_NAMES[x.gym.type]}</div>
                <div className="small">
                  <b className="accent">{som(x.price)}</b> · <span className={`lvl-text ${loadLevel(x.L)}`}>{loadText(x.L)}</span>
                </div>
              </div>
              <button className="btn small" data-open={x.gym.id} data-open-day={x.day} data-open-hour={x.hour}
                onClick={() => onOpen(x.gym.id, x.day, x.hour)}>Забронировать</button>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted" style={{ marginTop: 12 }}>Под ваш тариф и фильтры в ближайшие 24 часа свободных часов нет.</p>
      )}
    </section>
  );
}
