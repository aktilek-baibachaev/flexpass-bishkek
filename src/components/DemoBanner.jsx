// Плашка вверху каждой страницы: откуда данные (демо / пилот / реальные), сервер ли это, и ошибка связи.
import { useStore } from "../hooks/useStore.js";
import { shortDate } from "../lib/format.js";

const TEXTS = {
  pilot: "Пилот: залы реальные (с их согласия) · прогноз AI — по похожим демо-залам (синтетические данные) · оплата на месте",
  real: "Данные залов реальные",
  synthetic: "Демо: залы выдуманные, данные синтетические",
};

// source — поле source из JSON; text — свой текст (например, на карте)
export default function DemoBanner({ source, isDemoDay = false, today = "", text }) {
  const store = useStore();
  let line = text || TEXTS[source] || TEXTS.synthetic;
  if (store.IS_SERVER) line += " · сервер FlexPass: брони и деньги в базе PostgreSQL";
  if (isDemoDay) line += ` · демо-день ${shortDate(today)} (прогноз сделан не на сегодня)`;
  const err = (store.IS_PILOT && store.pilotStatus().error) || (store.IS_SERVER && store.serverStatus().error);
  return <div className={`demo-banner${err ? " warn" : ""}`}>{err ? `${line} · ${err}` : line}</div>;
}
