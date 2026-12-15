// Проверка пилотного режима без Google: запускает НАСТОЯЩИЙ pilot/apps_script.gs,
// а Google Таблицу заменяет таблицами в памяти (данные пропадают при остановке).
// Запуск (из корня репозитория):  node pilot/local_server.mjs
// Потом сайт:              npm run dev  →  http://localhost:5173/flexpass-bishkek/?pilot=local
import http from "node:http";
import fs from "node:fs";
import vm from "node:vm";

const PORT = 8001;

// ---------- Имитация Google Таблицы (только то, что использует apps_script.gs) ----------
function makeSheet() {
  const cells = []; // массив строк, каждая — массив текстов
  const sheet = {
    getMaxRows: () => 1000,
    getLastRow: () => cells.length,
    setFrozenRows: () => {},
    getDataRange: () => ({ getDisplayValues: () => cells.map((r) => r.map((v) => v ?? "")) }),
    getRange: (row, col, nRows, nCols) => ({
      setNumberFormat() { return this; },
      setFontWeight() { return this; },
      setValues(values) {
        values.forEach((vals, i) => {
          const r = row - 1 + i;
          while (cells.length <= r) cells.push([]);
          vals.forEach((v, j) => { cells[r][col - 1 + j] = String(v); });
        });
        return this;
      },
    }),
  };
  return sheet;
}

const sheets = {};
const fake = {
  SpreadsheetApp: {
    getActive: () => ({
      getSheetByName: (name) => sheets[name] || null,
      insertSheet: (name) => (sheets[name] = makeSheet()),
    }),
  },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  ContentService: {
    MimeType: { JSON: "json" },
    createTextOutput: (text) => ({ text, setMimeType() { return this; } }),
  },
  Utilities: {
    // Только форматы из apps_script.gs: yyyy-MM-dd, H, m
    formatDate(date, tz, fmt) {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).formatToParts(date).map((x) => [x.type, x.value]));
      if (fmt === "yyyy-MM-dd") return `${p.year}-${p.month}-${p.day}`;
      if (fmt === "H") return String(Number(p.hour));
      if (fmt === "m") return String(Number(p.minute));
      throw new Error(`Формат ${fmt} не поддержан`);
    },
  },
  console,
};

const code = fs.readFileSync(new URL("./apps_script.gs", import.meta.url), "utf8");
const gs = vm.createContext(fake);
vm.runInContext(code, gs);
vm.runInContext("setup()", gs);

// Два выдуманных зала для проверки (в настоящей Таблице — реальные залы с их согласия)
const pin1 = String(100000 + Math.floor(Math.random() * 900000));
vm.runInContext(`(function () {
  const sh = SpreadsheetApp.getActive().getSheetByName("settings");
  sh.getRange(2, 1, 2, 11).setValues([
    ["p1", "Пилот-зал 1 (тест)", "Центр", "gym", "standard", "40", "200", "400", "2", "", "${pin1}"],
    ["p2", "Пилот-студия 2 (тест)", "Джал", "yoga", "advanced", "15", "250", "400", "2", "21 22", "${pin1}"],
  ]);
})()`, gs);

// ---------- HTTP: GET → doGet, POST → doPost, ответы с CORS ----------
http.createServer((req, res) => {
  const send = (out) => {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" });
    res.end(out.text);
  };
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === "GET") return send(gs.doGet({ parameter: Object.fromEntries(url.searchParams) }));
  if (req.method === "POST") {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const out = gs.doPost({ postData: { contents: body } });
      console.log(new Date().toLocaleTimeString("ru-RU"), JSON.parse(body).action, "→", out.text.slice(0, 120));
      send(out);
    });
    return;
  }
  res.writeHead(405).end();
}).listen(PORT, () => {
  console.log(`Имитация Apps Script: http://localhost:${PORT}  (PIN тестовых залов p1 и p2: ${pin1})`);
  console.log("Сайт в пилотном режиме: http://localhost:5173/flexpass-bishkek/?pilot=local  (выключить: ?pilot=off)");
});
