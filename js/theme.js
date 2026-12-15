// Тема сайта: «Как в системе» (по умолчанию), «Светлая» или «Тёмная». Выбор хранится в localStorage (fp_theme).
// Это обычный скрипт (не модуль) в <head>: он ставит тему ДО того, как страница нарисуется, — без вспышки не той темы.
(function () {
  const KEY = "fp_theme";
  const systemLight = window.matchMedia("(prefers-color-scheme: light)");

  const choice = () => localStorage.getItem(KEY) || "system";

  // Поставить <html data-theme="light|dark"> и сообщить страницам (они перерисуют графики и карту)
  function apply(notify) {
    const c = choice();
    document.documentElement.dataset.theme = c === "system" ? (systemLight.matches ? "light" : "dark") : c;
    if (notify) window.dispatchEvent(new Event("fp-theme"));
  }

  apply(false);
  systemLight.addEventListener("change", () => apply(true));                          // сменилась тема в системе
  window.addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) apply(true); }); // другая вкладка

  window.fpTheme = {
    choice,
    set(value) {
      if (value === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, value);
      apply(true);
    },
  };
})();
