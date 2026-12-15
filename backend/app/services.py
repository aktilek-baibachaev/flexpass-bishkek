"""Логика FlexPass на сервере: брони, отмены, неявки, кабинет зала, выплаты, карта, инвесторы.

Правила денег — те же, что на сайте (docs/SPEC.md §2–§4, pricing.py = src/lib/pricing.js).
Все функции получают соединение conn и работают внутри одной транзакции запроса.
"""
import math
import secrets
import uuid
from datetime import date, datetime, timedelta

from . import pricing as P
from . import security, settings
from .timeutil import BISHKEK, minutes_until, monday_of

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # без похожих 0/O и 1/I
STATUS_RU = {"pending": "ожидает", "arrived": "пришёл", "cancelled": "отменена",
             "late_cancel": "поздняя отмена", "no_show": "не пришёл"}
PAYOUT_STATUSES = ("arrived", "no_show", "late_cancel")


class ApiError(Exception):
    """Ошибка для человека: status — HTTP-код, code — короткий ключ, message — текст по-русски."""

    def __init__(self, status: int, code: str, message: str, **extra):
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra


# ---------- Общее ----------

def _iso(value):
    if isinstance(value, datetime):
        return value.astimezone(BISHKEK).isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return value


def booking_out(b: dict) -> dict:
    """Бронь в том виде, в каком её ждёт сайт (как в localStorage демо-режима)."""
    return {
        "code": b["code"], "gym_id": b["gym_id"], "date": b["day"].isoformat(), "hour": b["hour"],
        "price": b["price"], "status": b["status"], "refund": b["refund"],
        "created_at": _iso(b["created_at"]), "checked_in_at": _iso(b.get("checked_in_at")),
        "cancelled_at": _iso(b.get("cancelled_at")), "is_synthetic": b.get("is_synthetic", False),
    }


def _now_bishkek(now: datetime) -> datetime:
    return now.astimezone(BISHKEK)


def settle_no_shows(conn, now: datetime) -> int:
    """Неявки: бронь «ожидает», а её час уже прошёл → «не пришёл», клиенту возвращаем 50%."""
    now = _now_bishkek(now)
    today = now.date()
    rows = conn.execute(
        """UPDATE bookings
              SET status = 'no_show', settled_at = %s, refund = floor(price * %s + 0.5)::int
            WHERE status = 'pending' AND (day < %s OR (day = %s AND hour < %s))
        RETURNING code, client_id, refund""",
        (now, P.NO_SHOW_REFUND, today, today, now.hour),
    ).fetchall()
    for r in rows:
        if r["client_id"]:
            conn.execute("UPDATE clients SET balance = balance + %s WHERE id = %s", (r["refund"], r["client_id"]))
            conn.execute(
                "INSERT INTO balance_tx (client_id, amount, kind, booking_code) VALUES (%s, %s, 'no_show_refund', %s)",
                (r["client_id"], r["refund"], r["code"]),
            )
    return len(rows)


def _gym(conn, gym_id: str, lock: bool = False) -> dict:
    row = conn.execute("SELECT * FROM gyms WHERE id = %s" + (" FOR UPDATE" if lock else ""), (gym_id,)).fetchone()
    if not row:
        raise ApiError(404, "no_gym", "Такого зала нет.")
    return row


def gym_out(g: dict) -> dict:
    """Зал для сайта. Цены и места — значения по умолчанию; текущие настройки зала — в /api/state."""
    return {
        "id": g["id"], "name": g["name"], "district": g["district"], "class": g["class"], "type": g["type"],
        "capacity": g["capacity"], "monthly_som": g["monthly_som"],
        "price_min": g["default_price_min"], "price_max": g["default_price_max"],
        "max_our_per_hour": g["default_max_our"], "closed_hours": [],
        "open_hour": g["open_hour"], "close_hour": g["close_hour"], "is_demo": g["is_demo"], "source": g["source"],
    }


def settings_out(g: dict) -> dict:
    return {"price_min": g["price_min"], "price_max": g["price_max"],
            "max_our_per_hour": g["max_our_per_hour"], "closed_hours": list(g["closed_hours"] or [])}


def _meta(conn, key: str, default=None):
    row = conn.execute("SELECT value FROM meta WHERE key = %s", (key,)).fetchone()
    return row["value"] if row else default


def _people_now(conn, gym_id: str) -> dict | None:
    return conn.execute("SELECT n, updated_at FROM people_now WHERE gym_id = %s", (gym_id,)).fetchone()


def _day_preds(conn, gym_id: str, day: date) -> list[float] | None:
    rows = conn.execute("SELECT hour, load_pred FROM forecasts WHERE gym_id = %s AND day = %s ORDER BY hour",
                        (gym_id, day)).fetchall()
    if len(rows) != len(P.HOURS):
        return None
    return [float(r["load_pred"]) for r in rows]


def _booked(conn, gym_id: str, day: date, hour: int) -> int:
    return conn.execute(
        "SELECT count(*) AS n FROM bookings WHERE gym_id = %s AND day = %s AND hour = %s "
        "AND status NOT IN ('cancelled', 'late_cancel')", (gym_id, day, hour)).fetchone()["n"]


# ---------- Сайт: залы, прогноз, состояние ----------

def site(conn) -> dict:
    gyms = conn.execute("SELECT * FROM gyms ORDER BY id").fetchall()
    rows = conn.execute("SELECT gym_id, day, hour, load_pred, load_actual FROM forecasts ORDER BY gym_id, day, hour").fetchall()
    days = sorted({r["day"].isoformat() for r in rows})
    by_gym: dict = {}
    for r in rows:
        d = by_gym.setdefault(r["gym_id"], {}).setdefault(r["day"].isoformat(), {"load_pred": [], "actual": []})
        d["load_pred"].append(round(float(r["load_pred"]), 3))
        d["actual"].append(None if r["load_actual"] is None else round(float(r["load_actual"]), 3))
    for days_of in by_gym.values():
        for d in days_of.values():
            actual = d.pop("actual")
            if any(x is not None for x in actual):
                d["load_actual_sofar"] = actual
    return {
        "gyms": [gym_out(g) for g in gyms],
        "forecast": {
            "source": _meta(conn, "forecast_source", "synthetic"),
            "generated_at": _meta(conn, "forecast_generated_at"),
            "timezone": "Asia/Bishkek", "days": days, "hours": P.HOURS, "gyms": by_gym,
        },
    }


def public_state(conn, now: datetime) -> dict:
    """Что видят все: настройки залов, «сейчас в зале», занятые места (без кодов, цен и клиентов)."""
    settle_no_shows(conn, now)
    today = _now_bishkek(now).date()
    gyms = conn.execute("SELECT * FROM gyms ORDER BY id").fetchall()
    people = conn.execute("SELECT gym_id, n, updated_at FROM people_now").fetchall()
    slots = conn.execute(
        """SELECT gym_id, day, hour, status FROM bookings
            WHERE day BETWEEN %s AND %s AND status NOT IN ('cancelled', 'late_cancel')
            ORDER BY gym_id, day, hour""",
        (today - timedelta(days=1), today + timedelta(days=1)),
    ).fetchall()
    return {
        "now": _iso(now),
        "settings": {g["id"]: settings_out(g) for g in gyms},
        "people_now": {p["gym_id"]: {"n": p["n"], "updated_at": _iso(p["updated_at"])} for p in people},
        "slots": [{"gym_id": s["gym_id"], "date": s["day"].isoformat(), "hour": s["hour"], "status": s["status"]}
                  for s in slots],
    }


# ---------- Клиент ----------

def create_client(conn) -> dict:
    client_id, token = uuid.uuid4(), security.new_token()
    conn.execute("INSERT INTO clients (id, token_hash, balance) VALUES (%s, %s, %s)",
                 (client_id, security.hash_token(token), P.START_BALANCE))
    conn.execute("INSERT INTO balance_tx (client_id, amount, kind) VALUES (%s, %s, 'start')", (client_id, P.START_BALANCE))
    return {"client_id": str(client_id), "token": token, "balance": P.START_BALANCE, "tariff": "none"}


def client_by_token(conn, token: str | None, lock: bool = False) -> dict:
    if not token:
        raise ApiError(401, "no_client", "Нет клиента: обновите страницу.")
    row = conn.execute("SELECT * FROM clients WHERE token_hash = %s" + (" FOR UPDATE" if lock else ""),
                       (security.hash_token(token),)).fetchone()
    if not row:
        raise ApiError(401, "no_client", "Клиент не найден: обновите страницу.")
    return row


def me(conn, client: dict, now: datetime) -> dict:
    settle_no_shows(conn, now)
    fresh = conn.execute("SELECT balance, tariff FROM clients WHERE id = %s", (client["id"],)).fetchone()
    rows = conn.execute("SELECT * FROM bookings WHERE client_id = %s ORDER BY day, hour, created_at",
                        (client["id"],)).fetchall()
    return {"balance": fresh["balance"], "tariff": fresh["tariff"], "bookings": [booking_out(b) for b in rows]}


def top_up(conn, client: dict, amount) -> dict:
    if not isinstance(amount, int) or amount <= 0 or amount > P.MAX_TOP_UP:
        raise ApiError(400, "bad_amount", f"Сумма — целое число от 1 до {P.MAX_TOP_UP} сом.")
    conn.execute("UPDATE clients SET balance = balance + %s WHERE id = %s", (amount, client["id"]))
    conn.execute("INSERT INTO balance_tx (client_id, amount, kind) VALUES (%s, %s, 'topup')", (client["id"], amount))
    return {"ok": True}


def choose_tariff(conn, client: dict, tariff_id: str) -> dict:
    t = P.TARIFFS.get(tariff_id)
    if not t:
        raise ApiError(400, "bad_tariff", "Такого тарифа нет.")
    credit = P.js_round(t["pay"] * (1 + t["bonus"]))
    conn.execute("UPDATE clients SET tariff = %s, balance = balance + %s WHERE id = %s", (tariff_id, credit, client["id"]))
    if credit:
        conn.execute("INSERT INTO balance_tx (client_id, amount, kind) VALUES (%s, %s, 'tariff')", (client["id"], credit))
    return {"ok": True, "credit": credit}


def _new_code(conn) -> str:
    while True:
        code = "FP-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(4))
        if not conn.execute("SELECT 1 FROM bookings WHERE code = %s", (code,)).fetchone():
            return code


def quote(conn, gym: dict, day: date, hour: int, now: datetime) -> dict:
    """Цена и доступность часа — так же, как на сайте (client/logic.js → slot)."""
    now = _now_bishkek(now)
    today = now.date()
    if day not in (today, today + timedelta(days=1)):
        raise ApiError(400, "bad_day", "Бронировать можно на сегодня и завтра.")
    if hour not in P.HOURS:
        raise ApiError(400, "bad_hour", "Зал работает с 07:00 до 22:00.")
    preds = _day_preds(conn, gym["id"], day)
    if preds is None:
        raise ApiError(409, "no_forecast", "На этот день ещё нет прогноза. Обновите модель (manage.py refresh-model).")
    if day == today and hour < now.hour:
        return {"open": False, "reason": "past", "price": None, "L": preds[P.HOURS.index(hour)], "source": "ai"}
    if day == today and hour == now.hour:
        load = P.current_load(gym["capacity"], hour, preds, _people_now(conn, gym["id"]), now)
    else:
        load = {"L": preds[P.HOURS.index(hour)], "source": "ai", "minutes_ago": None}
    reason = P.close_reason(load["L"], hour, gym["closed_hours"], gym["max_our_per_hour"],
                            _booked(conn, gym["id"], day, hour))
    price = P.visit_price(load["L"], gym["price_min"], gym["price_max"])
    return {"open": reason is None, "reason": reason, "price": price, "L": load["L"], "source": load["source"]}


def book(conn, client: dict, gym_id: str, day: date, hour: int, expected_price: int | None, now: datetime) -> dict:
    settle_no_shows(conn, now)
    gym = _gym(conn, gym_id, lock=True)            # блокируем зал: две брони одного часа не пройдут квоту вместе
    client = client_by_token_row(conn, client["id"])
    q = quote(conn, gym, day, hour, now)
    if not q["open"]:
        raise ApiError(409, "closed", f"Этот час купить нельзя: {P.REASON_TEXT[q['reason']]}.", reason=q["reason"])
    tariff = P.TARIFFS.get(client["tariff"], P.TARIFFS["none"])
    if gym["class"] not in tariff["classes"]:
        raise ApiError(409, "tariff", f"Тариф «{tariff['name']}» не включает этот класс залов.")
    price = q["price"]
    if expected_price is not None and expected_price != price:
        raise ApiError(409, "price_changed", f"Цена изменилась, пока вы выбирали: теперь {price} сом.", price=price)
    if client["balance"] < price:
        raise ApiError(402, "balance", f"Не хватает {price - client['balance']} сом. Нажмите «Пополнить».",
                       need=price - client["balance"])
    code = _new_code(conn)
    row = conn.execute(
        """INSERT INTO bookings (code, gym_id, client_id, day, hour, price, status, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, 'pending', %s) RETURNING *""",
        (code, gym_id, client["id"], day, hour, price, now),
    ).fetchone()
    conn.execute("UPDATE clients SET balance = balance - %s WHERE id = %s", (price, client["id"]))
    conn.execute("INSERT INTO balance_tx (client_id, amount, kind, booking_code) VALUES (%s, %s, 'booking', %s)",
                 (client["id"], -price, code))
    return booking_out(row)


def client_by_token_row(conn, client_id) -> dict:
    return conn.execute("SELECT * FROM clients WHERE id = %s FOR UPDATE", (client_id,)).fetchone()


def cancel(conn, client: dict, code: str, now: datetime) -> dict:
    settle_no_shows(conn, now)
    b = conn.execute("SELECT * FROM bookings WHERE code = %s FOR UPDATE", (code,)).fetchone()
    if not b or b["client_id"] != client["id"]:
        raise ApiError(404, "no_booking", "Такой брони нет.")
    if b["status"] != "pending":
        raise ApiError(409, "not_pending", f"Бронь уже в статусе «{STATUS_RU[b['status']]}».")
    terms = P.cancel_terms(b["price"], minutes_until(b["day"], b["hour"], now))
    if terms is None:
        raise ApiError(409, "started", "Час уже начался — отменить нельзя.")
    status = "late_cancel" if terms["late"] else "cancelled"
    row = conn.execute(
        "UPDATE bookings SET status = %s, refund = %s, cancelled_at = %s WHERE code = %s RETURNING *",
        (status, terms["refund"], now, code),
    ).fetchone()
    conn.execute("UPDATE clients SET balance = balance + %s WHERE id = %s", (terms["refund"], client["id"]))
    conn.execute("INSERT INTO balance_tx (client_id, amount, kind, booking_code) VALUES (%s, %s, 'refund', %s)",
                 (client["id"], terms["refund"], code))
    return {"refund": terms["refund"], "late": terms["late"], "booking": booking_out(row)}


# ---------- Кабинет зала ----------

def admin_login(conn, gym_id: str, code: str, now: datetime) -> dict:
    gym = _gym(conn, gym_id)
    since = now - timedelta(minutes=settings.LOGIN_WINDOW_MINUTES)
    fails = conn.execute("SELECT count(*) AS n FROM login_failures WHERE gym_id = %s AND at > %s",
                         (gym_id, since)).fetchone()["n"]
    if fails >= settings.LOGIN_ATTEMPTS:
        raise ApiError(429, "locked", f"Слишком много неверных кодов. Попробуйте через {settings.LOGIN_WINDOW_MINUTES} минут.")
    if not code or not security.check_code(str(code), gym["access_code_salt"], gym["access_code_hash"]):
        conn.execute("INSERT INTO login_failures (gym_id, at) VALUES (%s, %s)", (gym_id, now))
        conn.commit()  # неудачную попытку сохраняем, хотя запрос закончится ошибкой (иначе нет защиты от перебора)
        raise ApiError(401, "bad_code", "Неверный код доступа зала.")
    conn.execute("DELETE FROM login_failures WHERE gym_id = %s", (gym_id,))
    token = security.new_token()
    expires = now + timedelta(hours=settings.ADMIN_SESSION_HOURS)
    conn.execute("INSERT INTO admin_sessions (token_hash, gym_id, expires_at) VALUES (%s, %s, %s)",
                 (security.hash_token(token), gym_id, expires))
    return {"token": token, "gym_id": gym_id, "expires_at": _iso(expires)}


def admin_check(conn, token: str | None, gym_id: str, now: datetime) -> None:
    if not token:
        raise ApiError(401, "no_session", "Введите код доступа зала.")
    row = conn.execute("SELECT 1 FROM admin_sessions WHERE token_hash = %s AND gym_id = %s AND expires_at > %s",
                       (security.hash_token(token), gym_id, now)).fetchone()
    if not row:
        raise ApiError(401, "no_session", "Сессия зала закончилась. Введите код доступа ещё раз.")


def admin_logout(conn, token: str | None) -> None:
    if token:
        conn.execute("DELETE FROM admin_sessions WHERE token_hash = %s", (security.hash_token(token),))


def gym_bookings(conn, gym_id: str, now: datetime) -> list[dict]:
    settle_no_shows(conn, now)
    rows = conn.execute("SELECT * FROM bookings WHERE gym_id = %s ORDER BY day, hour, code", (gym_id,)).fetchall()
    return [booking_out(b) for b in rows]


def check_in(conn, gym_id: str, code: str, now: datetime) -> dict:
    settle_no_shows(conn, now)
    code = (code or "").strip().upper()
    b = conn.execute("SELECT * FROM bookings WHERE code = %s FOR UPDATE", (code,)).fetchone()
    if not b or b["gym_id"] != gym_id:
        raise ApiError(404, "no_booking", f"Брони {code} в этом зале нет.")
    if b["status"] != "pending":
        raise ApiError(409, "not_pending", f"Бронь {code} уже в статусе «{STATUS_RU[b['status']]}».")
    if b["day"] != _now_bishkek(now).date():
        raise ApiError(409, "not_today", f"Бронь {code} на {b['day'].isoformat()}, а не на сегодня.")
    conn.execute("UPDATE bookings SET status = 'arrived', checked_in_at = %s WHERE code = %s", (now, code))
    return {"code": code, "gym_id": gym_id, "price": b["price"], "share": P.gym_share(b["price"]), "at": _iso(now)}


def set_people(conn, gym_id: str, n, now: datetime) -> dict:
    gym = _gym(conn, gym_id)
    if not isinstance(n, int) or n < 0 or n > gym["capacity"] * 3:
        raise ApiError(400, "bad_people", f"Людей в зале — целое число от 0 до {gym['capacity'] * 3}.")
    conn.execute(
        """INSERT INTO people_now (gym_id, n, updated_at) VALUES (%s, %s, %s)
           ON CONFLICT (gym_id) DO UPDATE SET n = EXCLUDED.n, updated_at = EXCLUDED.updated_at""",
        (gym_id, n, now),
    )
    return {"n": n, "updated_at": _iso(now)}


def validate_settings(s: dict) -> dict:
    """Те же проверки, что validateSettings в src/components/admin/logic.js."""
    try:
        price_min, price_max, max_our = int(s["price_min"]), int(s["price_max"]), int(s["max_our_per_hour"])
    except (KeyError, TypeError, ValueError):
        raise ApiError(400, "bad_settings", "Укажите минимальную и максимальную цену и места в час.")
    closed = s.get("closed_hours") or []
    if price_min <= 0:
        raise ApiError(400, "bad_settings", "Минимальная цена должна быть больше 0.")
    if price_max < price_min:
        raise ApiError(400, "bad_settings", "Максимальная цена не может быть меньше минимальной.")
    if price_max > 100_000:
        raise ApiError(400, "bad_settings", "Максимальная цена — не больше 100 000 сом.")
    if max_our < 0 or max_our > 1000:
        raise ApiError(400, "bad_settings", "Мест в час — целое число, 0 или больше.")
    if not all(isinstance(h, int) and h in P.HOURS for h in closed):
        raise ApiError(400, "bad_settings", "Закрытые часы — от 07 до 22.")
    return {"price_min": price_min, "price_max": price_max, "max_our_per_hour": max_our,
            "closed_hours": sorted(set(closed))}


def save_settings(conn, gym_id: str, s: dict) -> dict:
    _gym(conn, gym_id)
    v = validate_settings(s)
    row = conn.execute(
        """UPDATE gyms SET price_min = %s, price_max = %s, max_our_per_hour = %s, closed_hours = %s
            WHERE id = %s RETURNING *""",
        (v["price_min"], v["price_max"], v["max_our_per_hour"], v["closed_hours"], gym_id),
    ).fetchone()
    return settings_out(row)


def reset_settings(conn, gym_id: str) -> dict:
    _gym(conn, gym_id)
    row = conn.execute(
        """UPDATE gyms SET price_min = default_price_min, price_max = default_price_max,
                  max_our_per_hour = default_max_our, closed_hours = '{}' WHERE id = %s RETURNING *""",
        (gym_id,),
    ).fetchone()
    return settings_out(row)


# ---------- Деньги зала и выплаты ----------

def _payout_rows(conn, gym_id: str, start: date, end: date) -> list[dict]:
    rows = conn.execute(
        """SELECT code, day, hour, price, status, refund, is_synthetic FROM bookings
            WHERE gym_id = %s AND day BETWEEN %s AND %s AND status = ANY(%s)
            ORDER BY day, hour, code""",
        (gym_id, start, end, list(PAYOUT_STATUSES)),
    ).fetchall()
    out = []
    for r in rows:
        kept = r["price"] - r["refund"] if r["status"] in ("no_show", "late_cancel") else r["price"]
        share = P.gym_share(kept)
        out.append({"code": r["code"], "date": r["day"].isoformat(), "hour": r["hour"], "price": r["price"],
                    "status": r["status"], "status_ru": STATUS_RU[r["status"]], "kept": kept, "share": share,
                    "fee": kept - share, "is_synthetic": r["is_synthetic"]})
    return out


def payout_week(conn, gym_id: str, any_day: date, now: datetime) -> dict:
    settle_no_shows(conn, now)
    _gym(conn, gym_id)
    start = monday_of(any_day)
    end = start + timedelta(days=6)
    rows = _payout_rows(conn, gym_id, start, end)
    closed = start + timedelta(days=7) <= monday_of(_now_bishkek(now).date())
    total = lambda key: sum(r[key] for r in rows)  # noqa: E731
    return {
        "gym_id": gym_id, "from": start.isoformat(), "to": end.isoformat(), "rows": rows,
        "price": total("price"), "kept": total("kept"), "share": total("share"), "fee": total("fee"),
        "visits": sum(1 for r in rows if r["status"] == "arrived"),
        "status": "paid" if closed else "pending",
        "pay_date": (start + timedelta(days=7)).isoformat(),
        "has_synthetic": any(r["is_synthetic"] for r in rows),
    }


def payout_csv(week: dict) -> str:
    """CSV как на сайте: разделитель «;», BOM — Excel с русскими настройками откроет без кракозябр."""
    lines = [["код", "дата", "час", "цена брони", "статус", "в расчёт", "залу", "комиссия"]]
    lines += [[r["code"], r["date"], f"{r['hour']:02d}:00", r["price"], r["status_ru"], r["kept"], r["share"], r["fee"]]
              for r in week["rows"]]
    lines.append(["итого", "", "", week["price"], "", week["kept"], week["share"], week["fee"]])
    return "﻿" + "\r\n".join(";".join(str(x) for x in line) for line in lines)


def close_weeks(conn, now: datetime) -> int:
    """Записать в payouts все закрытые недели (до текущего понедельника), которых там ещё нет."""
    this_monday = monday_of(_now_bishkek(now).date())
    first = conn.execute("SELECT min(day) AS d FROM bookings").fetchone()["d"]
    if not first:
        return 0
    count = 0
    for gym in conn.execute("SELECT id FROM gyms").fetchall():
        week = monday_of(first)
        while week < this_monday:
            exists = conn.execute("SELECT 1 FROM payouts WHERE gym_id = %s AND week_start = %s",
                                  (gym["id"], week)).fetchone()
            if not exists:
                w = payout_week(conn, gym["id"], week, now)
                if w["rows"]:
                    conn.execute(
                        """INSERT INTO payouts (gym_id, week_start, visits, gross, kept, gym_share, commission,
                                                status, paid_at, is_synthetic)
                           VALUES (%s, %s, %s, %s, %s, %s, %s, 'paid', %s, %s)""",
                        (gym["id"], week, w["visits"], w["price"], w["kept"], w["share"], w["fee"],
                         week + timedelta(days=7), w["has_synthetic"]),
                    )
                    count += 1
            week += timedelta(days=7)
    return count


def payout_history(conn, gym_id: str, now: datetime) -> list[dict]:
    close_weeks(conn, now)
    rows = conn.execute("SELECT * FROM payouts WHERE gym_id = %s ORDER BY week_start DESC LIMIT 8", (gym_id,)).fetchall()
    cur = payout_week(conn, gym_id, _now_bishkek(now).date(), now)
    out = [{"from": cur["from"], "to": cur["to"], "visits": cur["visits"], "gross": cur["price"], "kept": cur["kept"],
            "share": cur["share"], "fee": cur["fee"], "status": "pending", "pay_date": cur["pay_date"],
            "is_synthetic": cur["has_synthetic"]}]
    out += [{"from": r["week_start"].isoformat(), "to": (r["week_start"] + timedelta(days=6)).isoformat(),
             "visits": r["visits"], "gross": r["gross"], "kept": r["kept"], "share": r["gym_share"],
             "fee": r["commission"], "status": r["status"], "pay_date": _iso(r["paid_at"]),
             "is_synthetic": r["is_synthetic"]} for r in rows]
    return out


def dashboard(conn, gym_id: str, now: datetime) -> dict:
    """Сводка кабинета зала одним запросом (для интеграций и проверки; сайт считает то же сам)."""
    settle_no_shows(conn, now)
    nb = _now_bishkek(now)
    gym = _gym(conn, gym_id)
    today = nb.date()
    preds = _day_preds(conn, gym_id, today)
    people = _people_now(conn, gym_id)
    occupancy = None
    if preds and nb.hour in P.HOURS:
        load = P.current_load(gym["capacity"], nb.hour, preds, people, now)
        occupancy = {"L": load["L"], "people": round(load["L"] * gym["capacity"]), "source": load["source"],
                     "minutes_ago": load["minutes_ago"]}
    month_start = today.replace(day=1)
    money = _payout_rows(conn, gym_id, month_start, today)
    revenue = {
        "today": {"kept": sum(r["kept"] for r in money if r["date"] == today.isoformat()),
                  "share": sum(r["share"] for r in money if r["date"] == today.isoformat())},
        "month": {"kept": sum(r["kept"] for r in money), "share": sum(r["share"] for r in money),
                  "fee": sum(r["fee"] for r in money), "visits": sum(1 for r in money if r["status"] == "arrived")},
    }
    week_rows = conn.execute(
        "SELECT day, hour, load_pred FROM forecasts WHERE gym_id = %s AND day >= %s ORDER BY day, hour",
        (gym_id, today)).fetchall()
    week: dict = {}
    for r in week_rows:
        week.setdefault(r["day"].isoformat(), []).append(round(float(r["load_pred"]), 3))
    return {"gym": gym_out(gym), "settings": settings_out(gym), "occupancy_now": occupancy,
            "revenue": revenue, "forecast_week": week, "payouts": payout_history(conn, gym_id, now)}


# ---------- Карта ----------

def map_gyms(conn) -> dict:
    rows = conn.execute("SELECT * FROM real_gyms ORDER BY has_name DESC, name").fetchall()
    fetched = max((r["fetched_at"] for r in rows if r["fetched_at"]), default=None)
    return {
        "source": "OpenStreetMap", "license": "ODbL — © OpenStreetMap contributors", "fetched_at": _iso(fetched),
        "gyms": [{"id": r["osm_id"], "osm_id": r["osm_id"], "name": r["name"], "has_name": r["has_name"],
                  "kind": r["kind"], "address": r["address"], "website": r["website"], "lat": r["lat"], "lon": r["lon"],
                  "connected": r["connected"]} for r in rows],
    }


# ---------- Инвесторы ----------

def _metric_value(metrics: dict, key: str):
    m = metrics.get(key)
    return None if m is None else m["value"]


def investor(conn, now: datetime) -> dict:
    """Рынок (проверено / оценка) и платформа (смоделировано). Каждая цифра — со своей пометкой."""
    settle_no_shows(conn, now)
    rows = conn.execute("SELECT * FROM market_metrics ORDER BY section, sort, key").fetchall()
    metrics = {r["key"]: r for r in rows}

    # Оценка рынка абонементов: жители × доля с абонементом × средний месячный абонемент × 12
    pop = _metric_value(metrics, "population_bishkek")
    price = _metric_value(metrics, "monthly_price_median")
    flexible = _metric_value(metrics, "flexible_share")
    scenarios = []
    for name, key in (("низкий", "penetration_low"), ("базовый", "penetration_base"), ("высокий", "penetration_high")):
        pen = _metric_value(metrics, key)
        if pop and price and pen:
            members = pop * pen
            year = members * price * 12
            scenarios.append({"name": name, "penetration": pen, "members": round(members), "market_year_som": round(year),
                              "flexible_year_som": round(year * flexible) if flexible else None, "kind": "estimated"})

    # Платформа: брони в базе за последние 28 дней (сейчас почти все — синтетическая история демо-залов)
    today = _now_bishkek(now).date()
    since = today - timedelta(days=28)
    b = conn.execute(
        """SELECT count(*) FILTER (WHERE status = 'arrived') AS visits,
                  count(*) FILTER (WHERE status = 'no_show') AS no_show,
                  count(*) FILTER (WHERE status IN ('cancelled', 'late_cancel')) AS cancelled,
                  count(*) AS total,
                  count(*) FILTER (WHERE status = 'arrived' AND hour BETWEEN 11 AND 17) AS day_visits,
                  coalesce(avg(price) FILTER (WHERE status = 'arrived'), 0) AS avg_price,
                  bool_or(is_synthetic) AS any_synthetic, bool_and(is_synthetic) AS all_synthetic
             FROM bookings WHERE day >= %s AND day < %s""",
        (since, today),
    ).fetchone()
    money_rows = conn.execute(
        """SELECT price, status, refund FROM bookings
            WHERE day >= %s AND day < %s AND status IN ('arrived', 'no_show', 'late_cancel')""",
        (since, today),
    ).fetchall()
    kept = [r["price"] - r["refund"] if r["status"] != "arrived" else r["price"] for r in money_rows]
    gmv = sum(kept)
    fee = sum(k - P.gym_share(k) for k in kept)
    total = b["total"] or 0
    platform = {
        "kind": "synthetic" if (b["all_synthetic"] or total == 0) else "mixed",
        "period": {"from": since.isoformat(), "to": (today - timedelta(days=1)).isoformat()},
        "gyms": conn.execute("SELECT count(*) AS n FROM gyms").fetchone()["n"],
        "visits": b["visits"], "bookings": total,
        "gmv_som": gmv, "commission_som": fee, "gym_payouts_som": gmv - fee,
        "avg_visit_price": round(float(b["avg_price"])),
        "day_share": round(b["day_visits"] / b["visits"], 3) if b["visits"] else None,
        "no_show_rate": round(b["no_show"] / total, 3) if total else None,
        "cancel_rate": round(b["cancelled"] / total, 3) if total else None,
    }
    real_visits = conn.execute(
        "SELECT count(*) AS n FROM bookings WHERE NOT is_synthetic AND status = 'arrived'").fetchone()["n"]

    def metric_out(r):
        return {"key": r["key"], "section": r["section"], "label": r["label"], "value": r["value"],
                "value_text": r["value_text"], "unit": r["unit"], "kind": r["kind"], "source": r["source"],
                "source_url": r["source_url"], "as_of": _iso(r["as_of"]), "note": r["note"]}

    return {
        "as_of": today.isoformat(),
        "legend": {"verified": "Проверено: открытый источник, ссылка рядом",
                   "estimated": "Оценка команды: допущение, показываем формулу",
                   "synthetic": "Смоделировано: демо-данные, не реальные клиенты"},
        "metrics": [metric_out(r) for r in rows],
        "scenarios": scenarios,
        "platform": platform,
        "real_visits": real_visits,
    }
