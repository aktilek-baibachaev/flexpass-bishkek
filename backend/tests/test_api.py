"""API FlexPass целиком: клиент, брони, отмены, неявки, кабинет зала, выплаты, карта, инвесторы.

«Сейчас» — 15.12.2026 14:20 (conftest.NOW). Прогноз модели для g1 на 15.12:
14:00 → 0.224, 15:00 → 0.257, 16:00 → 0.304, 18:00 → 0.93, 19:00 → 1.0.
"""
from datetime import datetime, timedelta

from app import pricing as P
from app.timeutil import BISHKEK

from conftest import NOW, admin_headers, new_client

TODAY = NOW.date().isoformat()
TOMORROW = (NOW.date() + timedelta(days=1)).isoformat()


def price_of(api, gym_id: str, day: str, hour: int) -> int | None:
    """Цена, которую покажет сайт: прогноз из /api/site + настройки из /api/state + формула."""
    site = api.get("/api/site").json()
    state = api.get("/api/state").json()
    load = site["forecast"]["gyms"][gym_id][day]["load_pred"][P.HOURS.index(hour)]
    s = state["settings"][gym_id]
    return P.visit_price(load, s["price_min"], s["price_max"])


def book(api, client, gym_id="g1", day=TODAY, hour=16, expected=None):
    body = {"gym_id": gym_id, "date": day, "hour": hour}
    if expected is not None:
        body["expected_price"] = expected
    return api.post("/api/bookings", json=body, headers=client["headers"])


# ---------- Общие данные ----------

def test_health_and_site(api):
    h = api.get("/api/health").json()
    assert h["ok"] and h["db"] == "postgresql" and TODAY in h["forecast_days"]
    site = api.get("/api/site").json()
    assert len(site["gyms"]) == 8 and all(g["is_demo"] for g in site["gyms"])
    assert site["forecast"]["source"] == "synthetic" and site["forecast"]["hours"] == P.HOURS
    assert len(site["forecast"]["gyms"]["g1"][TODAY]["load_pred"]) == 16


def test_state_hides_codes_and_clients(api):
    c = new_client(api)
    assert book(api, c).status_code == 201
    slots = api.get("/api/state").json()["slots"]
    mine = [s for s in slots if s["gym_id"] == "g1" and s["date"] == TODAY and s["hour"] == 16]
    assert mine and set(mine[0]) == {"gym_id", "date", "hour", "status"}


# ---------- Клиент: баланс, тарифы, брони ----------

def test_new_client_has_start_balance(api):
    c = new_client(api)
    me = api.get("/api/me", headers=c["headers"]).json()
    assert me == {"balance": 1500, "tariff": "none", "bookings": []}


def test_requests_without_token_are_refused(api):
    assert api.get("/api/me").status_code == 401
    assert api.get("/api/me", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_booking_charges_price_from_forecast(api):
    c = new_client(api)
    price = price_of(api, "g1", TODAY, 16)
    assert price == 210
    r = book(api, c, expected=price)
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["code"].startswith("FP-") and b["price"] == 210 and b["status"] == "pending"
    me = api.get("/api/me", headers=c["headers"]).json()
    assert me["balance"] == 1500 - 210 and [x["code"] for x in me["bookings"]] == [b["code"]]


def test_price_follows_load(api):
    assert price_of(api, "g1", TODAY, 18) == 400            # загрузка 0.93 → максимальная цена
    assert price_of(api, "g1", TODAY, 19) is None           # 1.0 → зал полный
    c = new_client(api)
    r = book(api, c, hour=19)
    assert r.status_code == 409 and r.json()["reason"] == "full"


def test_price_changed_while_choosing(api):
    c = new_client(api)
    r = book(api, c, expected=200)
    assert r.status_code == 409 and r.json()["error"] == "price_changed" and r.json()["price"] == 210


def test_past_hour_and_far_day_are_refused(api):
    c = new_client(api)
    assert book(api, c, hour=13).json()["reason"] == "past"
    far = (NOW.date() + timedelta(days=2)).isoformat()
    assert book(api, c, day=far).json()["error"] == "bad_day"
    assert book(api, c, hour=23).json()["error"] == "bad_hour"


def test_tariff_limits_gym_class(api):
    c = new_client(api)
    r = api.post("/api/me/tariff", json={"tariff": "start"}, headers=c["headers"])
    assert r.json()["credit"] == 2625
    r = book(api, c, gym_id="g2", day=TOMORROW, hour=12)      # g2 — «средний» класс, «Старт» его не включает
    assert r.status_code == 409 and r.json()["error"] == "tariff"


def test_not_enough_balance(api):
    c = new_client(api)
    hours = [h for h in P.HOURS if (price_of(api, "g7", TOMORROW, h) or 0) >= 540][:3]
    assert len(hours) == 3
    assert book(api, c, "g7", TOMORROW, hours[0]).status_code == 201
    assert book(api, c, "g7", TOMORROW, hours[1]).status_code == 201
    r = book(api, c, "g7", TOMORROW, hours[2])
    assert r.status_code == 402 and r.json()["error"] == "balance" and r.json()["need"] > 0
    assert api.post("/api/me/topup", json={"amount": 1000}, headers=c["headers"]).status_code == 200
    assert book(api, c, "g7", TOMORROW, hours[2]).status_code == 201


def test_quota_of_our_places(api, codes):
    adm = admin_headers(api, codes, "g1")
    r = api.put("/api/admin/gyms/g1/settings", headers=adm,
                json={"price_min": 210, "price_max": 400, "max_our_per_hour": 1, "closed_hours": []})
    assert r.status_code == 200
    assert book(api, new_client(api)).status_code == 201
    r = book(api, new_client(api))
    assert r.status_code == 409 and r.json()["reason"] == "quota"


# ---------- Отмена и неявка ----------

def test_cancel_early_returns_everything(api):
    c = new_client(api)
    code = book(api, c, hour=16).json()["code"]               # 14:20 → до 16:00 100 минут
    r = api.post(f"/api/bookings/{code}/cancel", headers=c["headers"]).json()
    assert r["refund"] == 210 and r["late"] is False and r["booking"]["status"] == "cancelled"
    assert api.get("/api/me", headers=c["headers"]).json()["balance"] == 1500


def test_cancel_late_returns_half(api):
    c = new_client(api)
    code = book(api, c, hour=15).json()["code"]               # до 15:00 40 минут
    r = api.post(f"/api/bookings/{code}/cancel", headers=c["headers"]).json()
    assert r["refund"] == 105 and r["late"] is True and r["booking"]["status"] == "late_cancel"
    assert api.get("/api/me", headers=c["headers"]).json()["balance"] == 1500 - 210 + 105


def test_cancel_rules(api, set_now):
    c, other = new_client(api), new_client(api)
    code = book(api, c, hour=16).json()["code"]
    assert api.post(f"/api/bookings/{code}/cancel", headers=other["headers"]).status_code == 404
    set_now(NOW.replace(hour=16, minute=5))
    assert api.post(f"/api/bookings/{code}/cancel", headers=c["headers"]).json()["error"] == "started"


def test_no_show_returns_half(api, set_now):
    c = new_client(api)
    code = book(api, c, hour=15).json()["code"]
    set_now(NOW.replace(hour=16, minute=5))                   # час прошёл, клиент не пришёл
    me = api.get("/api/me", headers=c["headers"]).json()
    b = next(x for x in me["bookings"] if x["code"] == code)
    assert b["status"] == "no_show" and b["refund"] == 105
    assert me["balance"] == 1500 - 210 + 105


# ---------- Кабинет зала ----------

def test_admin_login_and_lockout(api, codes):
    assert api.post("/api/admin/login", json={"gym_id": "g2", "code": "000000"}).status_code == 401
    assert api.post("/api/admin/login", json={"gym_id": "nope", "code": "1"}).status_code == 404
    for _ in range(4):
        api.post("/api/admin/login", json={"gym_id": "g2", "code": "000000"})
    r = api.post("/api/admin/login", json={"gym_id": "g2", "code": codes["g2"]})
    assert r.status_code == 429                               # 5 неверных кодов за 10 минут — пауза
    assert api.post("/api/admin/login", json={"gym_id": "g3", "code": codes["g3"]}).status_code == 200


def test_admin_needs_own_session(api, codes):
    assert api.get("/api/admin/gyms/g1/bookings").status_code == 401
    adm = admin_headers(api, codes, "g1")
    assert api.get("/api/admin/gyms/g1/bookings", headers=adm).status_code == 200
    assert api.get("/api/admin/gyms/g2/bookings", headers=adm).status_code == 401
    api.post("/api/admin/logout", headers=adm)
    assert api.get("/api/admin/gyms/g1/bookings", headers=adm).status_code == 401


def test_check_in(api, codes):
    c = new_client(api)
    code = book(api, c, hour=16).json()["code"]
    later = book(api, c, day=TOMORROW, hour=12).json()["code"]
    adm1, adm2 = admin_headers(api, codes, "g1"), admin_headers(api, codes, "g2")
    assert api.post("/api/admin/gyms/g2/checkin", json={"code": code}, headers=adm2).status_code == 404
    assert api.post("/api/admin/gyms/g1/checkin", json={"code": later}, headers=adm1).json()["error"] == "not_today"
    r = api.post("/api/admin/gyms/g1/checkin", json={"code": " " + code.lower() + " "}, headers=adm1)
    assert r.status_code == 200 and r.json()["share"] == 168          # 210 − 20%
    assert api.post("/api/admin/gyms/g1/checkin", json={"code": code}, headers=adm1).json()["error"] == "not_pending"
    me = api.get("/api/me", headers=c["headers"]).json()
    assert next(x for x in me["bookings"] if x["code"] == code)["status"] == "arrived"


def test_people_now_changes_current_price(api, codes, set_now):
    adm = admin_headers(api, codes, "g1")
    assert api.post("/api/admin/gyms/g1/people", json={"n": 999}, headers=adm).status_code == 400
    assert api.post("/api/admin/gyms/g1/people", json={"n": 30}, headers=adm).status_code == 200
    assert api.get("/api/state").json()["people_now"]["g1"]["n"] == 30
    c = new_client(api)
    r = book(api, c, hour=14, expected=370)        # 30 из 40 → L 0.75 → 370 сом (прогноз дал бы 210)
    assert r.status_code == 201, r.text
    set_now(NOW + timedelta(minutes=90))           # отметке больше 60 минут → снова прогноз AI
    assert book(api, new_client(api), hour=15, expected=210).status_code == 201


def test_settings_validate_save_reset(api, codes):
    adm = admin_headers(api, codes, "g1")
    bad = {"price_min": 300, "price_max": 250, "max_our_per_hour": 8, "closed_hours": []}
    assert api.put("/api/admin/gyms/g1/settings", json=bad, headers=adm).status_code == 400
    bad_hour = {"price_min": 300, "price_max": 500, "max_our_per_hour": 8, "closed_hours": [3]}
    assert api.put("/api/admin/gyms/g1/settings", json=bad_hour, headers=adm).status_code == 400
    good = {"price_min": 300, "price_max": 500, "max_our_per_hour": 8, "closed_hours": [16, 16]}
    assert api.put("/api/admin/gyms/g1/settings", json=good, headers=adm).json()["closed_hours"] == [16]
    assert price_of(api, "g1", TODAY, 15) == 300
    assert book(api, new_client(api), hour=16).json()["reason"] == "gym"
    r = api.post("/api/admin/gyms/g1/settings/reset", headers=adm).json()
    assert r == {"price_min": 210, "price_max": 400, "max_our_per_hour": 8, "closed_hours": []}


def test_dashboard(api, codes):
    adm = admin_headers(api, codes, "g1")
    d = api.get("/api/admin/gyms/g1/dashboard", headers=adm).json()
    assert d["occupancy_now"]["source"] == "ai" and d["occupancy_now"]["people"] == 9      # 0.224 × 40
    assert len(d["forecast_week"]) == 7 and all(len(v) == 16 for v in d["forecast_week"].values())
    assert d["revenue"]["month"]["kept"] > 0                     # синтетическая история декабря
    assert d["payouts"][0]["status"] == "pending" and d["payouts"][1]["status"] == "paid"


# ---------- Выплаты ----------

def test_weekly_payout_and_csv(api, codes, set_now):
    c = new_client(api)
    adm = admin_headers(api, codes, "g1")
    arrived = book(api, c, hour=16).json()["code"]
    missed = book(api, c, hour=15).json()["code"]
    api.post("/api/admin/gyms/g1/checkin", json={"code": arrived}, headers=adm)
    set_now(NOW.replace(hour=17, minute=10))
    w = api.get(f"/api/admin/gyms/g1/payouts?week={TODAY}", headers=adm).json()
    assert w["from"] == "2026-12-14" and w["to"] == "2026-12-20" and w["status"] == "pending"
    rows = {r["code"]: r for r in w["rows"]}
    assert rows[arrived]["kept"] == 210 and rows[arrived]["share"] == 168 and rows[arrived]["fee"] == 42
    assert rows[missed]["status"] == "no_show" and rows[missed]["kept"] == 105 and rows[missed]["share"] == 84
    assert w["share"] + w["fee"] == w["kept"]
    csv = api.get(f"/api/admin/gyms/g1/payouts.csv?week={TODAY}", headers=adm)
    assert csv.headers["content-type"].startswith("text/csv")
    text = csv.content.decode("utf-8")
    assert text.startswith("﻿код;дата;час") and text.splitlines()[-1].startswith("итого;")
    assert f"{arrived};{TODAY};16:00;210;пришёл;210;168;42" in text


def test_closed_weeks_are_paid(api, codes):
    adm = admin_headers(api, codes, "g1")
    hist = api.get("/api/admin/gyms/g1/payouts/history", headers=adm).json()["weeks"]
    paid = [w for w in hist if w["status"] == "paid"]
    assert paid and all(w["is_synthetic"] for w in paid) and all(w["share"] + w["fee"] == w["kept"] for w in paid)
    assert api.get("/api/admin/gyms/g1/payouts?week=15-12-2026", headers=adm).status_code == 400


# ---------- Карта и инвесторы ----------

def test_map_has_real_names_and_no_numbers(api):
    m = api.get("/api/map").json()
    assert m["license"].startswith("ODbL") and len(m["gyms"]) >= 40
    named = [g for g in m["gyms"] if g["has_name"]]
    assert len(named) >= 30 and all(g["name"] and not g["name"].startswith("Зал №") for g in named)
    numeric = {"load", "L", "price", "price_min", "price_max", "capacity", "people", "monthly_som"}
    assert all(not numeric & set(g) for g in m["gyms"])


def test_investor_labels_every_number(api):
    inv = api.get("/api/investor").json()
    kinds = {m["kind"] for m in inv["metrics"]}
    assert kinds <= {"verified", "estimated", "synthetic"} and {"verified", "estimated"} <= kinds
    for m in inv["metrics"]:
        if m["kind"] == "verified":
            assert m["source"] and (m["source_url"] or m["key"] == "osm_gyms")
    base = next(s for s in inv["scenarios"] if s["name"] == "базовый")
    assert base["members"] == round(1_368_600 * 0.05) and base["market_year_som"] == round(1_368_600 * 0.05 * 3200 * 12)
    assert base["kind"] == "estimated"
    assert inv["platform"]["kind"] == "synthetic" and inv["platform"]["bookings"] > 0 and inv["real_visits"] == 0


# ---------- Модель ----------

def test_model_reload_only_from_this_computer(api):
    r = api.post("/api/admin/model/reload")
    assert r.status_code == 200 and r.json()["forecast_rows"] == 8 * 7 * 16
    r = api.post("/api/admin/model/reload", headers={"cf-connecting-ip": "1.2.3.4"})
    assert r.status_code == 403
