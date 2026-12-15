// «Сценарий масштаба» (docs/SCALE.md E): что было бы со всеми залами с карты — это симуляция,
// не реальные данные. Ниже «Сейчас»: в демо — честно «пилот не подключён»,
// в пилоте — залы и реальные визиты из Google Таблицы.
//   sc — поле scale из simulation.json; days — сколько дней в симуляции
import { som, pct } from "../../lib/format.js";
import { IS_PILOT } from "../../lib/store.js";
import { useStore } from "../../hooks/useStore.js";
import { useLoad } from "../../hooks/useSiteData.js";
import Kpi from "./Kpi.jsx";
import { thousands, millions } from "./aiFormat.js";

// «Сейчас» в демо: реальных визитов здесь нет
function NowDemo() {
  return (
    <p>
      Этот сайт работает в демо-режиме: пилот к нему не подключён, реальных визитов здесь нет.
      Залы в пилот подключаем только после письменного согласия.
    </p>
  );
}

// «Сейчас» в пилоте: сначала store.start() (первая загрузка Таблицы), потом числа из неё
function NowPilot() {
  const store = useStore(); // Таблица обновилась — числа перерисуются
  const { data: started, error } = useLoad("ai-pilot-start", () => store.start().then(() => true));
  if (error) return <p>Нет связи с таблицей пилота: {error.message}</p>;
  if (!started) return null; // ждём ответ Таблицы
  const visits = store.pilotArrivedTotal(); // null — старая версия Apps Script не отдаёт это число
  return (
    <div className="kpis even">
      <Kpi label="Залов в пилоте" value={store.pilotGyms().length} sub="с письменным согласием" />
      <Kpi label="Реальных визитов" value={visits === null ? "—" : thousands(visits)}
        sub={visits === null ? "обновите Apps Script (pilot/README.md)" : "с отметкой «Пришёл»"} />
    </div>
  );
}

export default function ScaleScenario({ sc, days }) {
  return (
    <>
      <div className="section-head">
        <h2 id="scaleTitle">Сценарий масштаба</h2><span className="source-pill synthetic">симуляция</span>
      </div>
      <p className="scale-warn">Сценарий масштаба — симуляция, не реальные данные</p>
      <p className="muted">
        Что было бы, если бы все {sc.n_gyms} залов с карты (столько нашлось в OpenStreetMap) работали с нами
        и {thousands(sc.n_clients)} условных клиентов платили нашу цену по загрузке. Цифры — из блока «Симуляция»
        выше: {days} дней пересчитаны на неделю и на месяц (30 дней).
      </p>
      <h3 style={{ margin: "16px 0 12px" }}>Сценарий: {sc.n_gyms} залов · {thousands(sc.n_clients)} условных клиентов</h3>
      <div className="kpis five">
        <Kpi label="Визитов в неделю" value={thousands(sc.visits_per_week)} sub="условных" />
        <Kpi label="В пустые часы" value={pct(sc.share_empty_hours)} lime
          sub="визитов в час, когда зал заполнен меньше чем на 40%" />
        <Kpi label="Выручка залов" value={millions(sc.gym_revenue_per_month)} sub="в месяц, после нашей комиссии" />
        <Kpi label="Наша комиссия" value={millions(sc.commission_per_month)} sub="в месяц, 20% от цены визита" />
        <Kpi label="Средняя цена визита" value={som(sc.avg_price)} sub="цена по загрузке" />
      </div>
      <div className="scale-now">
        <h3>Сейчас</h3>
        {IS_PILOT ? <NowPilot /> : <NowDemo />}
      </div>
    </>
  );
}
