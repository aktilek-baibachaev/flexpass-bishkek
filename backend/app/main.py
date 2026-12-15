"""FlexPass API (FastAPI). Запуск: python backend/manage.py serve — см. BACKEND.md.

Сайт (React) и API живут на одном адресе: бэкенд отдаёт собранный сайт по /flexpass-bishkek/,
а API — по /api/. Через Cloudflare Tunnel тот же адрес открывается из интернета.
"""
from datetime import date

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import ml, services, settings, timeutil
from .db import get_conn
from .services import ApiError

app = FastAPI(title="FlexPass API", version="1.0.0",
              description="Маркетплейс спортзалов Бишкека: брони, кабинет зала, выплаты, карта, рынок.")
app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_credentials=False,
                   allow_methods=["GET", "POST", "PUT", "OPTIONS"], allow_headers=["Authorization", "Content-Type"])


@app.exception_handler(ApiError)
def api_error(_: Request, err: ApiError):
    return JSONResponse(status_code=err.status, content={"ok": False, "error": err.code, "message": err.message, **err.extra})


def bearer(request: Request) -> str | None:
    value = request.headers.get("authorization", "")
    return value[7:].strip() if value.lower().startswith("bearer ") else None


# ---------- Модели запросов ----------

class TopUp(BaseModel):
    amount: int


class TariffIn(BaseModel):
    tariff: str


class BookingIn(BaseModel):
    gym_id: str
    date: date
    hour: int
    expected_price: int | None = None


class LoginIn(BaseModel):
    gym_id: str
    code: str


class CodeIn(BaseModel):
    code: str


class PeopleIn(BaseModel):
    n: int


class SettingsIn(BaseModel):
    price_min: int
    price_max: int
    max_our_per_hour: int
    closed_hours: list[int] = []


# ---------- Общие ----------

@app.get("/api/health")
def health(conn=Depends(get_conn)):
    days = services._meta(conn, "forecast_days", "")
    return {"ok": True, "mode": "server", "db": "postgresql", "now": timeutil.now().isoformat(),
            "forecast_days": [d for d in days.split(",") if d]}


@app.get("/api/site")
def site(conn=Depends(get_conn)):
    return services.site(conn)


@app.get("/api/state")
def state(conn=Depends(get_conn)):
    return services.public_state(conn, timeutil.now())


@app.get("/api/map")
def map_gyms(conn=Depends(get_conn)):
    return services.map_gyms(conn)


@app.get("/api/investor")
def investor(conn=Depends(get_conn)):
    return services.investor(conn, timeutil.now())


# ---------- Клиент ----------

@app.post("/api/clients", status_code=201)
def create_client(conn=Depends(get_conn)):
    return services.create_client(conn)


def _client(request: Request, conn):
    return services.client_by_token(conn, bearer(request))


@app.get("/api/me")
def me(request: Request, conn=Depends(get_conn)):
    return services.me(conn, _client(request, conn), timeutil.now())


@app.post("/api/me/topup")
def top_up(body: TopUp, request: Request, conn=Depends(get_conn)):
    return services.top_up(conn, _client(request, conn), body.amount)


@app.post("/api/me/tariff")
def tariff(body: TariffIn, request: Request, conn=Depends(get_conn)):
    return services.choose_tariff(conn, _client(request, conn), body.tariff)


@app.post("/api/bookings", status_code=201)
def book(body: BookingIn, request: Request, conn=Depends(get_conn)):
    return services.book(conn, _client(request, conn), body.gym_id, body.date, body.hour, body.expected_price,
                         timeutil.now())


@app.post("/api/bookings/{code}/cancel")
def cancel(code: str, request: Request, conn=Depends(get_conn)):
    return services.cancel(conn, _client(request, conn), code.upper(), timeutil.now())


# ---------- Кабинет зала (нужен код доступа) ----------

@app.post("/api/admin/login")
def admin_login(body: LoginIn, conn=Depends(get_conn)):
    return services.admin_login(conn, body.gym_id, body.code, timeutil.now())


@app.post("/api/admin/logout")
def admin_logout(request: Request, conn=Depends(get_conn)):
    services.admin_logout(conn, bearer(request))
    return {"ok": True}


def _admin(gym_id: str, request: Request, conn):
    services.admin_check(conn, bearer(request), gym_id, timeutil.now())


@app.get("/api/admin/gyms/{gym_id}/bookings")
def gym_bookings(gym_id: str, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return {"bookings": services.gym_bookings(conn, gym_id, timeutil.now())}


@app.post("/api/admin/gyms/{gym_id}/checkin")
def check_in(gym_id: str, body: CodeIn, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return services.check_in(conn, gym_id, body.code, timeutil.now())


@app.post("/api/admin/gyms/{gym_id}/people")
def people(gym_id: str, body: PeopleIn, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return services.set_people(conn, gym_id, body.n, timeutil.now())


@app.put("/api/admin/gyms/{gym_id}/settings")
def save_settings(gym_id: str, body: SettingsIn, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return services.save_settings(conn, gym_id, body.model_dump())


@app.post("/api/admin/gyms/{gym_id}/settings/reset")
def reset_settings(gym_id: str, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return services.reset_settings(conn, gym_id)


@app.get("/api/admin/gyms/{gym_id}/dashboard")
def dashboard(gym_id: str, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return services.dashboard(conn, gym_id, timeutil.now())


def _week(week: str | None) -> date:
    if not week:
        return timeutil.now().date()
    try:
        return date.fromisoformat(week)
    except ValueError:
        raise ApiError(400, "bad_week", "Неделя — дата в формате ГГГГ-ММ-ДД.")


@app.get("/api/admin/gyms/{gym_id}/payouts")
def payouts(gym_id: str, request: Request, week: str | None = None, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return services.payout_week(conn, gym_id, _week(week), timeutil.now())


@app.get("/api/admin/gyms/{gym_id}/payouts/history")
def payout_history(gym_id: str, request: Request, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    return {"weeks": services.payout_history(conn, gym_id, timeutil.now())}


@app.get("/api/admin/gyms/{gym_id}/payouts.csv")
def payouts_csv(gym_id: str, request: Request, week: str | None = None, conn=Depends(get_conn)):
    _admin(gym_id, request, conn)
    w = services.payout_week(conn, gym_id, _week(week), timeutil.now())
    return Response(services.payout_csv(w), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="flexpass-vyplaty-{gym_id}-{w["from"]}.csv"'})


@app.post("/api/admin/model/reload")
def model_reload(request: Request, conn=Depends(get_conn)):
    """Перечитать прогноз и посещаемость из файлов модели. Только с этого компьютера, не через туннель."""
    local = request.client and request.client.host in ("127.0.0.1", "::1", "testclient")
    if not local or "cf-connecting-ip" in request.headers:
        raise ApiError(403, "local_only", "Обновлять модель можно только на компьютере с бэкендом.")
    return {"forecast_rows": ml.load_forecasts(conn), "attendance_rows": ml.load_attendance(conn)}


# ---------- Сайт (собранный React) ----------

def _index_html() -> str:
    html = (settings.DIST_DIR / "index.html").read_text(encoding="utf-8")
    # Метка для сайта: «API на этом же адресе» → серверный режим (src/lib/api.js)
    return html.replace("</head>", '<meta name="flexpass-api" content="same-origin"></head>', 1)


if (settings.DIST_DIR / "index.html").exists():
    @app.get("/", include_in_schema=False)
    def root():
        return RedirectResponse(f"{settings.SITE_BASE}/")

    @app.get(f"{settings.SITE_BASE}", include_in_schema=False)
    @app.get(f"{settings.SITE_BASE}/", include_in_schema=False)
    @app.get(f"{settings.SITE_BASE}/index.html", include_in_schema=False)
    def index():
        return HTMLResponse(_index_html(), headers={"Cache-Control": "no-cache"})

    app.mount(settings.SITE_BASE, StaticFiles(directory=settings.DIST_DIR), name="site")
