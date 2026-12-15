# Бэкенд FlexPass: FastAPI + PostgreSQL + Cloudflare Tunnel

Сайт (React) и бэкенд разделены. Бэкенд работает **на компьютере команды**, база — PostgreSQL там же, а в интернет его выводит **Cloudflare Tunnel**. Прогноз загрузки делает та же Python-модель (`model/`), бэкенд загружает её результат в базу.

```
браузер ──https──► Cloudflare Tunnel (https://….trycloudflare.com)
                         │
                         ▼  компьютер команды (Windows)
              cloudflared.exe ──► uvicorn 127.0.0.1:8000 ─┬─ /flexpass-bishkek/  собранный сайт (dist/)
                                  backend/app (FastAPI)    └─ /api/…             API
                                         │
                                         ▼
                              PostgreSQL 17 (127.0.0.1:5433)
                                         ▲
             model/*.py (LightGBM) → public/data/forecast.json, model/data/occupancy.csv
             model/fetch_real_gyms.py → public/data/real_gyms.json (реальные залы из OSM)
```

## Режимы сайта

| Режим | Когда | Где данные |
|---|---|---|
| **Сервер** | сайт открыт с бэкенда (локально или через туннель) — бэкенд вставляет в страницу `<meta name="flexpass-api">`; или ссылка `…/flexpass-bishkek/?api=https://….trycloudflare.com` (браузер запоминает, `?api=off` — забыть) | PostgreSQL: общие для всех браузеров |
| Демо | GitHub Pages без `?api=` | `localStorage` этого браузера |
| Пилот | `PILOT_API_URL` в `src/lib/config.js` | Google Таблица (Apps Script) |

Код страниц один и тот же: все действия идут через `src/lib/store.js`, запросы к API — `src/lib/api.js`.

## Запуск на Windows (без прав администратора)

1. **Один раз:** двойной щелчок по `backend\setup.cmd`. Скрипт:
   - ставит пакеты бэкенда в `.venv` (PyPI: fastapi, uvicorn, psycopg);
   - скачивает **PostgreSQL 17** — официальный архив EDB для Windows (без установки и службы) — в папку `runtime` рядом с репозиторием;
   - скачивает **cloudflared** — официальный релиз Cloudflare на GitHub;
   - создаёт базу `flexpass` и пользователя со случайным паролем → `backend\.env` (в git не попадает);
   - заполняет базу (`manage.py seed --reset`) и собирает сайт (`npm ci`, `npm run build`).
2. **Запуск:** `backend\start.cmd` — PostgreSQL, бэкенд и туннель. В окне будут адреса:
   - на этом компьютере: http://127.0.0.1:8000/flexpass-bishkek/ (документация API: http://127.0.0.1:8000/docs);
   - в интернете: `https://….trycloudflare.com/flexpass-bishkek/` — **адрес новый при каждом запуске** (quick tunnel, без аккаунта). Он же записан в `runtime\tunnel_url.txt`.
3. **Остановить:** `backend\stop.cmd`.

Коды доступа залов (кабинет «Зал»): `python backend\manage.py codes` или файл `backend\.secrets\access_codes.json`. В базе хранится только хэш кода. Код не меняется при пересборке базы.

Другие команды (из корня репозитория, `.venv\Scripts\python`):

```powershell
python backend\manage.py seed --reset      # пересобрать базу с нуля (коды залов сохраняются)
python backend\manage.py refresh-model     # погода → синтетика → обучение LightGBM → прогноз в базу
python backend\manage.py export-static     # снимок «Инвесторам» для сайта без сервера → public/data/investor.json
python model\fetch_real_gyms.py            # заново скачать реальные залы из OpenStreetMap, потом seed
```

Постоянный адрес вместо случайного: именованный туннель Cloudflare (нужен аккаунт и свой домен) — `cloudflared tunnel login`, `cloudflared tunnel create flexpass`, маршрут на `http://127.0.0.1:8000`.

## API

Ответ с ошибкой: `{"ok": false, "error": "код", "message": "текст для человека"}`. Полное описание с примерами — http://127.0.0.1:8000/docs.

| Метод и путь | Кто | Что делает |
|---|---|---|
| `GET /api/health` | все | сервер и база живы, дни прогноза |
| `GET /api/site` | все | залы и прогноз модели (тот же формат, что `forecast.json`) |
| `GET /api/state` | все | настройки залов, «сейчас в зале», занятые места (без кодов, цен и клиентов) |
| `GET /api/map` | все | реальные залы из OpenStreetMap: название, вид, адрес, сайт — без цифр |
| `GET /api/investor` | все | рынок и платформа, у каждой цифры метка verified / estimated / synthetic |
| `POST /api/clients` | все | новый анонимный клиент: токен в браузере, стартовый баланс 1 500 сом |
| `GET /api/me` | клиент | баланс, тариф, мои брони |
| `POST /api/me/topup`, `POST /api/me/tariff` | клиент | пополнить (демо, без оплаты), выбрать тариф |
| `POST /api/bookings` | клиент | бронь: сервер сам считает цену по прогнозу и настройкам зала, проверяет квоту, тариф, баланс и `expected_price` (цена не изменилась) |
| `POST /api/bookings/{code}/cancel` | клиент | отмена: ≥ 60 мин до начала — 100%, позже — 50% |
| `POST /api/admin/login`, `/logout` | зал | вход по коду доступа, сессия 12 часов; 5 неверных кодов за 10 минут — пауза |
| `GET /api/admin/gyms/{id}/bookings` | зал | брони с кодами и ценами |
| `POST /api/admin/gyms/{id}/checkin` | зал | «Пришёл» по коду брони (только сегодня, только свой зал) |
| `POST /api/admin/gyms/{id}/people` | зал | «сейчас в зале N» — 60 минут цена считается по ней |
| `PUT /api/admin/gyms/{id}/settings`, `POST …/settings/reset` | зал | мин./макс. цена, мест в час, закрытые часы |
| `GET /api/admin/gyms/{id}/dashboard` | зал | загрузка сейчас, выручка, прогноз на неделю, выплаты |
| `GET /api/admin/gyms/{id}/payouts?week=`, `…/payouts/history`, `…/payouts.csv?week=` | зал | выплата недели, прошлые недели, отчёт CSV (`;`, BOM для Excel) |
| `POST /api/admin/model/reload` | только этот компьютер | перечитать прогноз модели в базу (через туннель — 403) |

**Неявка** («не пришёл»): бронь «ожидает», а её час прошёл. Сервер при каждом запросе переводит такие брони в `no_show` и возвращает клиенту **50%** цены на баланс; вторая половина делится как за визит (зал — 80%, комиссия — 20%). В демо-режиме то же делает браузер.

## База (backend/app/schema.sql)

`gyms` (8 демо-залов и их настройки, хэш кода доступа) · `real_gyms` (реальные залы OSM, без цифр) · `forecasts` (прогноз модели) · `attendance_hourly` (история загрузки — синтетика генератора) · `clients`, `balance_tx` (баланс и все движения денег) · `bookings` · `people_now` · `admin_sessions`, `login_failures` · `payouts` (закрытые недели) · `market_metrics` (рынок: verified / estimated / synthetic).

## Данные: что реальное, что нет

- **Проверено (verified):** названия и адреса залов на карте — OpenStreetMap (ODbL); население Бишкека — Нацстатком через 24.kg; цены абонементов и разовых визитов — 2ГИС (проверено вручную 14–15.12.2026, `backend/data/market.json`, у каждой цифры ссылка); курс доллара — НБКР.
- **Оценка (estimated):** доля жителей с абонементом (3 / 5 / 8%), доля «гибких» посетителей (30%) — допущения команды, на странице «Инвесторам» показана формула.
- **Смоделировано (synthetic):** 8 демо-залов, их загрузка (генератор модели), история броней за 4 недели (`backend/app/seed.py`: спрос выше там, где зал пустой и цена ниже; доли статусов: пришёл 86%, неявка 5%, отмена 6%, поздняя отмена 3%), выплаты по этой истории. В интерфейсе такие строки помечены «смоделировано» или «*».

Цифры о реальных залах (загрузка, цены) мы **не выдумываем**: на карте их нет.

## Тесты

```powershell
.venv\Scripts\pip install -r backend\requirements-dev.txt
.venv\Scripts\python -m pytest backend\tests -q          # 43 проверки, база flexpass_test (TEST_DATABASE_URL из backend\.env)
npm test                                                  # формула цены и правила денег на сайте (Vitest)
python backend\e2e_smoke.py http://127.0.0.1:8000         # весь сценарий в браузере (Playwright), 11 проверок
```

Тесты бэкенда пересоздают базу `flexpass_test` и не трогают рабочую.

## Безопасность и ограничения — честно

- Туннель открывает бэкенд в интернет. Защищено: кабинет зала (код доступа, хэш в базе, пауза после 5 ошибок), обновление модели (только с этого компьютера), CORS только для GitHub Pages и локальной разработки. Сам uvicorn слушает только 127.0.0.1.
- Клиенты анонимные: кто угодно может создать клиента и бронь с демо-деньгами. Ограничения частоты запросов нет — для демо на хакатоне это допустимо, для запуска нужен вход по телефону и лимиты.
- Денег нет: «Пополнить» — без оплаты.
- Quick tunnel без гарантии работы и с новым адресом при каждом запуске; компьютер должен быть включён.
- Адрес туннеля — другой сайт для браузера: при новом адресе браузер получает нового анонимного клиента (брони в базе остаются).
