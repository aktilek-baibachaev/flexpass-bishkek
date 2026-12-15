// Пилот: PIN зала. Без PIN страница только показывает данные.
// PIN проверяет Таблица, хранится он только в этой вкладке (sessionStorage, см. lib/store.js).
// Хук нужен двум местам: блоку PIN (вход/выход) и действиям зала («Пришёл», ±N, цены) — им нужен PIN.
import { useRef, useState } from "react";
import * as store from "../../lib/store.js";

export function usePin(gymId) {
  const boxRef = useRef(null);    // блок PIN — к нему прокручиваем страницу
  const inputRef = useRef(null);  // поле PIN — в него ставим курсор
  const [msg, setMsg] = useState("");  // предупреждение под полем
  const [loggedIn, setLoggedIn] = useState(() => store.hasPin(gymId));

  async function login(pin) {
    try {
      await store.login(gymId, pin);
      setMsg("");
      setLoggedIn(true);
    } catch (err) {
      setMsg(err.message);
    }
  }

  function logout() {
    store.logout(gymId);
    setMsg("");
    setLoggedIn(false);
  }

  // Действию зала нужен PIN: если его нет — показываем поле PIN и возвращаем true («не продолжать»)
  function required() {
    if (!store.IS_PILOT || store.hasPin(gymId)) return false;
    boxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    inputRef.current?.focus();
    setMsg("Сначала введите PIN зала.");
    return true;
  }

  return { boxRef, inputRef, msg, loggedIn, login, logout, required };
}
