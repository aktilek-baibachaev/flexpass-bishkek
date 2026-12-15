import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base — имя репозитория: сайт на GitHub Pages живёт по адресу …github.io/flexpass-bishkek/
export default defineConfig({
  base: "/flexpass-bishkek/",
  plugins: [react()],
  // Весь сайт — один файл JS (~580 КБ, ~180 КБ при передаче): для демо это нормально, не предупреждать
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: "node", // проверяем чистые функции (src/lib/*.test.js), браузер не нужен
  },
});
