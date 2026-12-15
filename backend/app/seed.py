"""Наполнение базы: залы, прогноз модели, история посещаемости, карта, рынок и синтетическая история броней.

Реальные данные (verified): названия и адреса залов из OpenStreetMap, рыночные цифры с источниками.
Всё про посещения, брони, выручку и выплаты демо-залов — синтетика (is_synthetic = true),
с допущениями ниже. Ничего синтетического не выдаётся за реальное.
"""
import json
import math
import random
from datetime import date, datetime, timedelta

from . import ml, security, services, settings
from . import pricing as P
from .db import create_schema
from .timeutil import BISHKEK

CODES_FILE = settings.SECRETS_DIR / "access_codes.json"

# Допущения синтетической истории броней (для страницы «Инвесторам» и кабинета зала)
HISTORY_DAYS = 28
RATE_BY_CLASS = {"standard": 0.9, "advanced": 0.7, "premium": 0.45}   # брони в час при пустом зале
WEEKEND_FACTOR = 0.8
STATUS_SHARES = [("arrived", 0.86), ("no_show", 0.05), ("cancelled", 0.06), ("late_cancel", 0.03)]
SEED = 42


def access_codes(gym_ids: list[str]) -> dict:
    """Коды доступа залов: берём сохранённые (чтобы пересборка базы их не меняла), новым залам — новые."""
    settings.SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    codes = json.loads(CODES_FILE.read_text(encoding="utf-8")) if CODES_FILE.exists() else {}
    changed = False
    for gid in gym_ids:
        if gid not in codes:
            codes[gid] = security.new_access_code()
            changed = True
    if changed:
        CODES_FILE.write_text(json.dumps(codes, ensure_ascii=False, indent=1), encoding="utf-8")
    return codes


def load_gyms(conn) -> list[dict]:
    data = json.loads((settings.DATA_DIR / "gyms.json").read_text(encoding="utf-8"))
    gyms = data["gyms"]
    codes = access_codes([g["id"] for g in gyms])
    for g in gyms:
        salt = security.new_salt()
        conn.execute(
            """INSERT INTO gyms (id, name, district, class, type, capacity, monthly_som, price_min, price_max,
                                 max_our_per_hour, closed_hours, default_price_min, default_price_max, default_max_our,
                                 open_hour, close_hour, is_demo, source, access_code_salt, access_code_hash)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, district = EXCLUDED.district,
                    class = EXCLUDED.class, type = EXCLUDED.type, capacity = EXCLUDED.capacity,
                    monthly_som = EXCLUDED.monthly_som, default_price_min = EXCLUDED.default_price_min,
                    default_price_max = EXCLUDED.default_price_max, default_max_our = EXCLUDED.default_max_our,
                    access_code_salt = EXCLUDED.access_code_salt, access_code_hash = EXCLUDED.access_code_hash""",
            (g["id"], g["name"], g["district"], g["class"], g["type"], g["capacity"], g.get("monthly_som"),
             g["price_min"], g["price_max"], g["max_our_per_hour"], g.get("closed_hours", []),
             g["price_min"], g["price_max"], g["max_our_per_hour"], g.get("open_hour", 7), g.get("close_hour", 22),
             g.get("is_demo", True), data.get("source", "demo") == "demo" and "synthetic" or "partner",
             salt, security.hash_code(codes[g["id"]], salt)),
        )
    return gyms


def load_real_gyms(conn) -> int:
    """Реальные залы для карты: real_gyms.json (OSM с названиями, model/fetch_real_gyms.py)."""
    path = settings.DATA_DIR / "real_gyms.json"
    if not path.exists():
        return 0
    data = json.loads(path.read_text(encoding="utf-8"))
    conn.execute("DELETE FROM real_gyms")
    fetched = (data.get("fetched_at") or "")[:10] or None
    for g in data["gyms"]:
        conn.execute(
            """INSERT INTO real_gyms (osm_id, name, has_name, kind, address, website, lat, lon, connected, fetched_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (g["osm_id"], g["name"], g.get("has_name", True), g.get("kind"), g.get("address"), g.get("website"),
             g["lat"], g["lon"], g.get("connected", False), fetched),
        )
    return len(data["gyms"])


def load_market(conn, real_gyms_count: int) -> int:
    data = json.loads((settings.BACKEND_DIR / "data" / "market.json").read_text(encoding="utf-8"))
    metrics = list(data["metrics"])
    if real_gyms_count:
        osm = json.loads((settings.DATA_DIR / "real_gyms.json").read_text(encoding="utf-8"))
        metrics.append({
            "key": "osm_gyms", "section": "market", "sort": 2, "label": "Спортзалов Бишкека в OpenStreetMap",
            "value": real_gyms_count, "unit": "объектов", "kind": "verified",
            "source": "OpenStreetMap (Overpass API)", "source_url": "https://www.openstreetmap.org",
            "as_of": (osm.get("fetched_at") or "")[:10] or None,
            "note": "OSM неполный: реальных залов больше, это нижняя граница."})
    sim_path = settings.DATA_DIR / "simulation.json"
    if sim_path.exists():  # результаты симуляции модели (simulate_market.py) — synthetic
        s = json.loads(sim_path.read_text(encoding="utf-8"))
        note = "Симуляция на условных клиентах: параметры — наши допущения (simulate_market.py)."
        for i, (key, label, value, value_text, unit) in enumerate([
            ("sim_clients", "Условных клиентов в симуляции", s["n_clients"], None, "чел."),
            ("sim_avg_price", "Средняя цена визита при цене по загрузке", s["dynamic"]["avg_price"], None, "сом"),
            ("sim_day_share", "Визиты 11–17: цена по загрузке против разовой цены", None,
             f"{round(s['dynamic']['share_day_11_17'] * 100)}% против {round(s['fixed']['share_day_11_17'] * 100)}%", None),
            ("sim_gym_revenue_month", "Выручка залов в месяц (сценарий масштаба)", s["scale"]["gym_revenue_per_month"], None, "сом"),
            ("sim_commission_month", "Комиссия FlexPass в месяц (сценарий масштаба)", s["scale"]["commission_per_month"], None, "сом"),
        ], start=1):
            metrics.append({"key": key, "section": "simulation", "sort": i, "label": label, "value": value,
                            "value_text": value_text, "unit": unit, "kind": "synthetic",
                            "source": f"simulate_market.py: {s['n_gyms']} залов, {s['days']} дней", "note": note})
    conn.execute("DELETE FROM market_metrics")
    for m in metrics:
        conn.execute(
            """INSERT INTO market_metrics (key, section, label, value, value_text, unit, kind, source, source_url,
                                           as_of, note, sort)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (m["key"], m["section"], m["label"], m.get("value"), m.get("value_text"), m.get("unit"), m["kind"],
             m.get("source"), m.get("source_url"), m.get("as_of"), m.get("note"), m.get("sort", 0)),
        )
    return len(metrics)


def _poisson(rng: random.Random, lam: float) -> int:
    """Число событий Пуассона (алгоритм Кнута — для маленьких λ хватает)."""
    if lam <= 0:
        return 0
    limit, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def generate_history(conn, now: datetime, days: int = HISTORY_DAYS) -> int:
    """Синтетические брони демо-залов за прошлые дни: больше там, где зал пустой и цена ниже.

    Загрузка часа — из attendance_hourly (тот же генератор, на котором училась модель).
    Цена — по формуле сервиса. Статусы — по долям STATUS_SHARES (допущение).
    """
    conn.execute("DELETE FROM bookings WHERE is_synthetic")
    rng = random.Random(SEED)
    today = now.astimezone(BISHKEK).date()
    gyms = conn.execute("SELECT * FROM gyms ORDER BY id").fetchall()
    used: set[str] = set()
    rows = []
    for g in gyms:
        att = {(r["ts"].date(), r["ts"].hour): float(r["load"]) for r in conn.execute(
            "SELECT ts, load FROM attendance_hourly WHERE gym_id = %s AND ts >= %s AND ts < %s",
            (g["id"], today - timedelta(days=days), today)).fetchall()}
        for back in range(days, 0, -1):
            day = today - timedelta(days=back)
            factor = WEEKEND_FACTOR if day.weekday() >= 5 else 1.0
            for hour in P.HOURS:
                load = att.get((day, hour))
                if load is None or hour in (g["closed_hours"] or []):
                    continue
                price = P.visit_price(load, g["default_price_min"], g["default_price_max"])
                if price is None:
                    continue
                lam = RATE_BY_CLASS[g["class"]] * factor * (1 - min(load, 1.0)) ** 1.5
                n = min(_poisson(rng, lam), g["default_max_our"])
                for _ in range(n):
                    status = _pick_status(rng)
                    while True:
                        code = "FP-" + "".join(rng.choice(services.CODE_ALPHABET) for _ in range(4))
                        if code not in used:
                            used.add(code)
                            break
                    start = datetime(day.year, day.month, day.day, hour, tzinfo=BISHKEK)
                    created = start - timedelta(minutes=rng.randint(70, 60 * 20))
                    refund, checked, cancelled = 0, None, None
                    if status == "arrived":
                        checked = start + timedelta(minutes=rng.randint(0, 40))
                    elif status == "cancelled":
                        refund, cancelled = price, start - timedelta(minutes=rng.randint(60, 600))
                    elif status == "late_cancel":
                        refund, cancelled = P.js_round(price * P.LATE_CANCEL_REFUND), start - timedelta(minutes=rng.randint(5, 55))
                    else:  # no_show
                        refund = P.no_show_refund(price)
                    created = min(created, cancelled or created)
                    rows.append((code, g["id"], day, hour, price, status, refund, created, checked, cancelled,
                                 start + timedelta(hours=1) if status == "no_show" else None))
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO bookings (code, gym_id, client_id, day, hour, price, status, refund, created_at,
                                     checked_in_at, cancelled_at, settled_at, is_synthetic)
               VALUES (%s, %s, NULL, %s, %s, %s, %s, %s, %s, %s, %s, %s, true)""", rows)
    return len(rows)


def _pick_status(rng: random.Random) -> str:
    x, acc = rng.random(), 0.0
    for status, share in STATUS_SHARES:
        acc += share
        if x < acc:
            return status
    return STATUS_SHARES[-1][0]


def seed(conn, now: datetime, reset: bool = False, history: bool = True) -> dict:
    create_schema(conn, reset=reset)
    report = {"gyms": len(load_gyms(conn))}
    report["forecast_rows"] = ml.load_forecasts(conn)
    report["attendance_rows"] = ml.load_attendance(conn)
    report["real_gyms"] = load_real_gyms(conn)
    report["market_metrics"] = load_market(conn, report["real_gyms"])
    if history:
        report["synthetic_bookings"] = generate_history(conn, now)
        conn.execute("DELETE FROM payouts WHERE is_synthetic")
        report["closed_weeks"] = services.close_weeks(conn, now)
    ml.set_meta(conn, "seeded_at", now.isoformat())
    return report
