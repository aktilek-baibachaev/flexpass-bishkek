// Вход зала. pin — результат usePin().
// Пилот: PIN зала (проверяет Google Таблица). Сервер: код доступа зала (проверяет бэкенд,
// коды выдаёт команда FlexPass: python backend/manage.py codes). В коде сайта кодов нет.
import * as store from "../../lib/store.js";

export default function PinBox({ pin }) {
  // В демо вход не нужен — блок скрыт
  if (!store.IS_PILOT && !store.IS_SERVER) return <section className="card pin-box hidden" id="pinBox" />;
  const server = store.IS_SERVER;
  const what = server ? "Код доступа зала" : "PIN зала";

  function submit(e) {
    e.preventDefault();
    pin.login(pin.inputRef.current.value.trim());
  }

  return (
    <section className="card pin-box" id="pinBox" ref={pin.boxRef}>
      {pin.loggedIn ? (
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="ok">{server
            ? "Вы вошли как администратор зала: брони, отметка «Пришёл», «сейчас в зале», цены, деньги и выплаты."
            : "PIN введён: можно отмечать визиты, «сейчас в зале» и менять цены."}</span>
          <button type="button" className="btn ghost small" id="pinLogout" onClick={pin.logout}>Выйти</button>
        </div>
      ) : (
        <>
          <form id="pinForm" className="row" style={{ flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={submit}>
            <label>{what} <input id="pinInput" ref={pin.inputRef} type="password" inputMode="numeric" autoComplete="off" maxLength={12} /></label>
            <button className="btn">Войти</button>
          </form>
          <div className="muted small" style={{ marginTop: 8 }}>
            {server
              ? "Кабинет зала открывается по коду доступа: его выдаёт команда FlexPass. На сервере хранится только хэш кода; 5 неверных кодов подряд — пауза 10 минут."
              : "Пилот: PIN зала выдаёт команда FlexPass, он хранится только в Google Таблице. Без PIN страница только показывает данные."}
          </div>
          <div id="pinMsg" className="small">{pin.msg && <span className="warn">{pin.msg}</span>}</div>
        </>
      )}
    </section>
  );
}
