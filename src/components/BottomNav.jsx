// Меню приложения клиента из 4 вкладок: на телефоне внизу экрана, на ноутбуке сверху (CSS .app-tabs).
import { NavLink } from "react-router-dom";
import Icon from "./Icon.jsx";

const TABS = [
  { to: "/", icon: "grid", text: "Залы" },
  { to: "/map", icon: "map", text: "Карта" },
  { to: "/visits", icon: "ticket", text: "Визиты" },
  { to: "/profile", icon: "user", text: "Профиль" },
];

export default function BottomNav() {
  return (
    <nav className="app-tabs" aria-label="Меню клиента">
      {TABS.map((t) => (
        // NavLink сам ставит class="active" и aria-current="page" на текущей вкладке
        <NavLink key={t.to} to={t.to} end><Icon name={t.icon} />{t.text}</NavLink>
      ))}
    </nav>
  );
}
