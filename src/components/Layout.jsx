// Общая рамка страниц: плашка «демо / пилот», шапка (логотип, Клиент · Зал · AI, тема, «Сбросить демо»)
// и, для страниц клиента, нижнее меню из 4 вкладок.
//   banner — свойства для <DemoBanner> ({ source, isDemoDay, today } или { text })
//   active — какой пункт шапки подсвечен: "client" | "gym" | "ai" | "investor"
//   tabs   — показать нижнее меню клиента
//   title  — заголовок вкладки браузера
import { useEffect } from "react";
import { Link } from "react-router-dom";
import * as store from "../lib/store.js";
import DemoBanner from "./DemoBanner.jsx";
import ThemePicker from "./ThemePicker.jsx";
import BottomNav from "./BottomNav.jsx";

async function resetDemo() {
  if (!window.confirm("Сбросить демо? Баланс, брони и настройки залов вернутся к началу.")) return;
  await store.resetDemo();
  window.location.reload();
}

export default function Layout({ banner = {}, active, tabs = false, title = "FlexPass — один баланс для залов Бишкека", children }) {
  useEffect(() => { document.title = title; }, [title]);

  // Отступ снизу под нижнее меню (CSS body.has-tabs)
  useEffect(() => {
    document.body.classList.toggle("has-tabs", tabs);
    return () => document.body.classList.remove("has-tabs");
  }, [tabs]);

  const link = (to, name, text) => <Link to={to} className={active === name ? "active" : undefined}>{text}</Link>;
  return (
    <>
      <DemoBanner {...banner} />
      <header className="topbar">
        <Link className="logo" to="/">Flex<span>Pass</span></Link>
        <nav>
          {link("/", "client", "Клиент")}
          {link("/gym", "gym", "Зал")}
          {link("/ai", "ai", "AI")}
          {link("/investor", "investor", "Инвесторам")}
        </nav>
        <ThemePicker />
        {/* В пилоте и на сервере данные общие (Таблица, PostgreSQL) — сбрасывать из браузера нечего */}
        {!store.IS_PILOT && !store.IS_SERVER && <button className="link-btn" onClick={resetDemo}>Сбросить демо</button>}
      </header>
      {tabs && <BottomNav />}
      {children}
    </>
  );
}
