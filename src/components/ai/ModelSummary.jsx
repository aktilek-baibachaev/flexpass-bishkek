// Заголовок страницы и 4 главных числа: ошибка модели, ошибка простого метода,
// насколько модель точнее и откуда данные (синтетические или реальные).
//   m — metrics.json; pub — metrics_public.json (null, если файла нет: тогда без строки про открытые данные)
import { pp, num, period } from "./aiFormat.js";

export default function ModelSummary({ m, pub }) {
  const better = Math.round((1 - m.mae_model_pp / m.mae_baseline_week_pp) * 100);
  const better4w = Math.round((1 - m.mae_model_pp / m.mae_baseline_4w_pp) * 100);
  const real = m.source === "real";
  return (
    <>
      <section>
        <h1>Прогноз загрузки залов</h1>
        <p className="lead" id="headline" style={{ marginTop: 12 }}>
          Модель ошибается в среднем на <b>{pp(m.mae_model_pp)}</b> загрузки
          (≈ {Math.round(m.mae_model_people)} чел. на зал), простой метод «как неделю назад» — на {pp(m.mae_baseline_week_pp)}
          {pub && (
            <>
              <br />
              <span className="muted">
                На реальных открытых данных (спортзал в США) модель тоже точнее простых методов: {num(pub.mae_model_people)} чел.
                против {num(pub.mae_baseline_week_people)} — блок ниже.
              </span>
            </>
          )}
        </p>
      </section>

      <section className="kpis even" style={{ marginTop: 24 }}>
        <div className="card kpi">
          <div className="label">Ошибка модели (MAE)</div>
          <div className="value lime" id="kModel">{pp(m.mae_model_pp)}</div>
          <div className="muted small" id="kModelSub">≈ {Math.round(m.mae_model_people)} чел. на зал в час</div>
        </div>
        <div className="card kpi">
          <div className="label">Ошибка простого метода</div>
          <div className="value" id="kBase">{pp(m.mae_baseline_week_pp)}</div>
          <div className="muted small">«тот же час неделю назад»</div>
        </div>
        <div className="card kpi">
          <div className="label">Модель точнее на</div>
          <div className="value" id="kBetter">{better}%</div>
          <div className="muted small" id="kBetterSub">чем «неделю назад»; чем «среднее за 4 недели» — на {better4w}%</div>
        </div>
        <div className="card kpi">
          <div className="label">Данные</div>
          <div>
            <span className={`source-pill ${real ? "real" : "synthetic"}`} id="kSource">{real ? "реальные" : "синтетические"}</span>
          </div>
          <div className="muted small" id="kSourceSub">тест {period(m.test_period)}</div>
        </div>
      </section>
    </>
  );
}
