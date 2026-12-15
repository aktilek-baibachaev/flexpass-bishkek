// Пилот: блок PIN зала (проверяет Таблица; в коде PIN нет). pin — результат usePin().
import * as store from "../../lib/store.js";

export default function PinBox({ pin }) {
  // В демо PIN не нужен — блок скрыт
  if (!store.IS_PILOT) return <section className="card pin-box hidden" id="pinBox" />;

  function submit(e) {
    e.preventDefault();
    pin.login(pin.inputRef.current.value.trim());
  }

  return (
    <section className="card pin-box" id="pinBox" ref={pin.boxRef}>
      {pin.loggedIn ? (
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="ok">PIN введён: можно отмечать визиты, «сейчас в зале» и менять цены.</span>
          <button type="button" className="btn ghost small" id="pinLogout" onClick={pin.logout}>Выйти</button>
        </div>
      ) : (
        <>
          <form id="pinForm" className="row" style={{ flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={submit}>
            <label>PIN зала <input id="pinInput" ref={pin.inputRef} type="password" inputMode="numeric" autoComplete="off" maxLength={12} /></label>
            <button className="btn">Войти</button>
          </form>
          <div className="muted small" style={{ marginTop: 8 }}>
            Пилот: PIN зала выдаёт команда FlexPass, он хранится только в Google Таблице. Без PIN страница только показывает данные.
          </div>
          <div id="pinMsg" className="small">{pin.msg && <span className="warn">{pin.msg}</span>}</div>
        </>
      )}
    </section>
  );
}
