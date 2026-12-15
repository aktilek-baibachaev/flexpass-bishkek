// «Сейчас в зале N»: администратор отмечает число людей кнопками −5 −1 +1 +5.
// Отметка свежая (не старше FRESH_MINUTES) — клиенты видят её и цену по ней, иначе — прогноз AI.
//   predNow — прогноз AI на текущий час (0…1); pinRequired() — true, если в пилоте нет PIN.
import { useEffect, useState } from "react";
import { HOURS, FRESH_MINUTES } from "../../lib/config.js";
import * as store from "../../lib/store.js";
import { pct } from "../../lib/format.js";
import LoadRing from "../LoadRing.jsx";
import { timeHM } from "./logic.js";

const DELTAS = [[-5, "−5"], [-1, "−1"], [1, "+1"], [5, "+5"]];

export default function PeopleNow({ gym, clock, predNow, pinRequired }) {
  const [error, setError] = useState("");
  // Ошибку показываем до следующего обновления страницы (раз в 30 секунд), потом снова обычный текст
  useEffect(() => setError(""), [clock]);

  const p = store.peopleNow(gym.id);

  async function change(delta) {
    if (pinRequired()) return;
    const now = store.peopleNow(gym.id);
    const start = now ? now.n : Math.round(predNow * gym.capacity); // первый раз — от прогноза
    try {
      await store.setPeopleNow(gym.id, Math.max(0, Math.min(gym.capacity, start + delta)));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  let info;
  if (!p) {
    info = HOURS.includes(clock.hour)
      ? <span className="muted">Ещё не отмечали — клиенты видят прогноз AI ({pct(predNow)}). Нажмите кнопку, чтобы начать с прогноза.</span>
      : <span className="muted">Сейчас зал закрыт (работает 07:00–22:00).</span>;
  } else {
    const minutes = Math.max(0, Math.floor((clock.now - new Date(p.updated_at)) / 60000)); // как в pricing.js
    const fresh = minutes <= FRESH_MINUTES;
    info = (
      <>
        <span className="muted">{`обновлено ${minutes} мин назад (в ${timeHM(p.updated_at)})`}</span><br />
        {fresh
          ? <span className="ok">Клиенты видят эти данные и цену по ним.</span>
          : <span className="warn">{`Больше ${FRESH_MINUTES} минут — у клиентов снова прогноз AI. Обновите число.`}</span>}
      </>
    );
  }

  return (
    <div className="card kpi people">
      <div className="label">Сейчас в зале</div>
      <div className="people-top">
        <div id="peopleRing"><LoadRing L={p ? p.n / gym.capacity : predNow} size={76} /></div>
        <div>
          <div className="value" id="peopleN">{p ? p.n : "—"}</div>
          <div className="muted small" id="peopleCap">{`из ${gym.capacity} мест`}</div>
        </div>
      </div>
      <div className="people-btns">
        {DELTAS.map(([delta, text]) => (
          <button key={delta} className="btn ghost" data-delta={delta} onClick={() => change(delta)}>{text}</button>
        ))}
      </div>
      <div id="peopleInfo" className="small">{error ? <span className="warn">{error}</span> : info}</div>
    </div>
  );
}
