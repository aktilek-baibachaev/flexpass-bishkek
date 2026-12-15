// Переключатель темы в шапке: «Как в системе», «Светлая», «Тёмная». Сама тема — в скрипте index.html (window.fpTheme).
import { useEffect, useState } from "react";

export default function ThemePicker() {
  const [choice, setChoice] = useState(() => window.fpTheme.choice());
  useEffect(() => {
    const update = () => setChoice(window.fpTheme.choice()); // выбор в другой вкладке
    window.addEventListener("fp-theme", update);
    return () => window.removeEventListener("fp-theme", update);
  }, []);
  return (
    <span className="theme-pick">
      <select aria-label="Тема оформления" value={choice}
        onChange={(e) => { setChoice(e.target.value); window.fpTheme.set(e.target.value); }}>
        <option value="system">Как в системе</option>
        <option value="light">Светлая</option>
        <option value="dark">Тёмная</option>
      </select>
    </span>
  );
}
