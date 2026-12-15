// «Деньги» за месяц: сколько заплатили клиенты, комиссия, сколько получил зал.
// В пилоте клиент платит залу на месте — комиссии нет.
//   month — визиты для денег за месяц (moneyVisits из logic.js).
import * as store from "../../lib/store.js";
import { som } from "../../lib/format.js";
import { COMMISSION, LATE_KEPT, sum } from "./logic.js";

export default function Money({ month }) {
  const paid = sum(month, "price");
  const share = sum(month, "share");
  return (
    <section className="card" id="secMoney">
      <h2>Деньги</h2>
      <div id="money">
        {store.IS_PILOT ? (
          <>
            <div className="money-line"><span>Клиенты заплатили вам на месте</span><b className="ok">{som(paid)}</b></div>
            <p className="muted small" style={{ marginTop: 12 }}>
              Пилот: клиент платит залу напрямую по цене брони, мы деньги не принимаем и комиссию не берём.
              {` После пилота — оплата через сервис и комиссия ${COMMISSION}%.`}
            </p>
          </>
        ) : (
          <>
            <div className="money-line"><span className="muted">Клиенты заплатили за месяц</span><b>{som(paid)}</b></div>
            <div className="money-line"><span className="muted">{`Комиссия сервиса ${COMMISSION}%`}</span><b>{som(paid - share)}</b></div>
            <div className="money-line"><span>Вы получили за месяц</span><b className="ok">{som(share)}</b></div>
            <p className="muted small" style={{ marginTop: 12 }}>
              Комиссию видит только зал, клиент видит итоговую цену. Цена визита фиксируется в момент брони.
              Неявка («не пришёл») считается как визит: место было занято под клиента.
              {` Поздняя отмена — в расчёт идёт удержанная часть цены брони (${LATE_KEPT}).`}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
