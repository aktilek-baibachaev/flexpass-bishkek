// Карточка зала в списке: кольцо загрузки (откуда цифра), цена сейчас, подсказка «Дешевле в …», кнопка брони.
// Ночью зал закрыт — показываем ближайший час, который можно купить.
import LoadRing from "../LoadRing.jsx";
import * as store from "../../lib/store.js";
import { CLASS_NAMES, TYPE_NAMES } from "../../lib/config.js";
import { som, hh, loadLevel, loadText } from "../../lib/format.js";

// Зал работает: загрузка и цена на текущий час
function NowBody({ page, gym, now, nextOpen, nextText, range }) {
  const hint = now.open ? page.cheaperSoon(gym, now) : null;
  return (
    <>
      <div className={`load-line lvl-text ${loadLevel(now.L)}`}>Сейчас {loadText(now.L)}</div>
      {now.open ? (
        <>
          <div>
            <div className="price-now">{som(now.price)}</div>
            <div className="muted small">цена сейчас · в этом зале {range}</div>
          </div>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {now.almostFull && <span className="badge red">мест мало</span>}
            {hint && <span className="pill lime tiny">Дешевле в {hh(hint.hour)} — {som(hint.price)}</span>}
          </div>
        </>
      ) : (
        <>
          <div className="price-closed">Мест нет{nextOpen ? `, ближайшее свободное время — ${nextText}` : ""}</div>
          <div className="muted small">в этом зале {range}</div>
        </>
      )}
    </>
  );
}

// Ночью: «Сейчас закрыто» и цена ближайшего часа, который можно купить
function NightBody({ page, nextOpen, range }) {
  return (
    <>
      <div className="load-line muted">Сейчас закрыто · работает 07:00–22:00</div>
      {nextOpen && (
        <div>
          <div className="price-now soon">{som(nextOpen.price)}</div>
          <div className="muted small">{page.dayWord(nextOpen.day)} в {hh(nextOpen.hour)} · в этом зале {range}</div>
        </div>
      )}
    </>
  );
}

export default function GymCard({ page, gym, onOpen }) {
  const { site, clock } = page;
  const s = store.gymSettings(gym);
  const range = `${s.price_min}–${s.price_max} сом`;
  const ups = page.upcomingSlots(gym);
  // Ближайший час, который можно купить (кроме текущего)
  const nextOpen = ups.find((x) => x.open && !(x.day === site.today && x.hour === clock.hour));
  const nextText = nextOpen ? `${nextOpen.day === site.today ? "" : "завтра "}${hh(nextOpen.hour)}` : "";

  let L, src, body;
  if (page.isOpenNow()) {
    const now = page.slot(gym, site.today, clock.hour);
    L = now.L;
    src = now.source === "gym" ? `данные зала, ${now.minutesAgo} мин назад` : "прогноз AI";
    body = <NowBody page={page} gym={gym} now={now} nextOpen={nextOpen} nextText={nextText} range={range} />;
  } else {
    const next = nextOpen || ups[0];
    L = next ? next.L : 0;
    src = next ? `прогноз AI на ${hh(next.hour)}` : "прогноз AI";
    body = <NightBody page={page} nextOpen={nextOpen} range={range} />;
  }

  return (
    <article className="card gym-card">
      <div className="gym-top">
        <div>
          <h3>{gym.name}</h3>
          <div className="muted small">{gym.district} · {TYPE_NAMES[gym.type]} · {CLASS_NAMES[gym.class]}</div>
        </div>
        <div className="ring-box"><LoadRing L={L} /><div className="src">{src}</div></div>
      </div>
      {body}
      <button className="btn block" data-open={gym.id} onClick={() => onOpen(gym.id)}>Забронировать</button>
    </article>
  );
}
