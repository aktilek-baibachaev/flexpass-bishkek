// Серверный режим: бэкенд FastAPI + PostgreSQL (папка backend/, BACKEND.md).
// Сайт сам понимает, где API:
//  - сайт открыт с бэкенда (http://127.0.0.1:8000 или адрес Cloudflare Tunnel) — бэкенд вставляет
//    в страницу <meta name="flexpass-api" content="same-origin">, API на том же адресе;
//  - сайт на GitHub Pages или npm run dev — адрес API в ссылке: ?api=https://….trycloudflare.com
//    (браузер его запоминает), ?api=off — забыть и вернуться в демо-режим.
// Нет ни того, ни другого — демо-режим (localStorage) или пилот (Apps Script), как раньше.
const KEY = "fp_api_url";

function detect() {
  const meta = document.querySelector('meta[name="flexpass-api"]')?.getAttribute("content");
  if (meta === "same-origin") return location.origin;
  if (meta) return meta.replace(/\/+$/, "");
  const param = new URLSearchParams(location.search).get("api");
  try {
    if (param === "off") localStorage.removeItem(KEY);
    else if (param && /^https?:\/\//.test(param)) localStorage.setItem(KEY, param.replace(/\/+$/, ""));
    return localStorage.getItem(KEY) || "";
  } catch {
    return param && /^https?:\/\//.test(param) ? param.replace(/\/+$/, "") : "";
  }
}

export const API_BASE = detect();
export const IS_SERVER = Boolean(API_BASE);

// Ошибка API с текстом для человека (бэкенд отвечает { ok: false, error, message })
export class ApiError extends Error {
  constructor(status, data = {}) {
    const text = typeof data.message === "string" ? data.message
      : status === 422 ? "Проверьте введённые данные." : `Ошибка сервера (${status}).`;
    super(text);
    this.status = status;
    this.code = data.error || null;
    this.data = data;
  }
}

// Запрос к API. token — токен клиента или зала (заголовок Authorization: Bearer …).
export async function api(path, { method = "GET", body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method, headers, cache: "no-store", body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new ApiError(0, { message: `Нет связи с сервером FlexPass (${err.message}).` });
  }
  const isJson = (res.headers.get("content-type") || "").includes("json");
  if (!res.ok) throw new ApiError(res.status, isJson ? await res.json() : {});
  return isJson ? res.json() : res;
}
