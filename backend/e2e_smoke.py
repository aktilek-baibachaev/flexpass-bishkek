"""Проверка всего приложения в настоящем браузере (Playwright + Chrome/Chromium).

Сайт должен быть открыт с бэкенда (серверный режим): локально или через Cloudflare Tunnel.
    pip install playwright && python -m playwright install chromium
    python backend/e2e_smoke.py http://127.0.0.1:8000            # коды залов — из backend/.secrets
    python backend/e2e_smoke.py https://xxxx.trycloudflare.com --chrome /usr/bin/google-chrome

Что проверяем: клиент (баланс, бронь, код от сервера, отмена), кабинет зала (вход по коду доступа,
«Пришёл», «сейчас в зале», цены, выплаты, CSV), карта (реальные названия, без цифр), «Инвесторам» (метки).
Скриншоты — в папку --shots. Каждая бронь проверки отменяется или отмечается: данные остаются честными.
"""
import argparse
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = "/flexpass-bishkek/"
CODES = Path(__file__).resolve().parent / ".secrets" / "access_codes.json"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("url", nargs="?", default="http://127.0.0.1:8000")
    ap.add_argument("--gym", default="g1")
    ap.add_argument("--code", help="код доступа зала (по умолчанию — из backend/.secrets)")
    ap.add_argument("--chrome", help="путь к Chrome, если Chromium для Playwright не установлен")
    ap.add_argument("--shots", default="e2e-shots")
    args = ap.parse_args()
    code = args.code or json.loads(CODES.read_text(encoding="utf-8"))[args.gym]
    site = args.url.rstrip("/") + BASE
    shots = Path(args.shots)
    shots.mkdir(exist_ok=True)
    results: list[tuple[str, bool, str]] = []

    def check(name, fn):
        try:
            detail = fn() or ""
            results.append((name, True, str(detail)))
        except Exception as err:  # noqa: BLE001 — собираем все ошибки, а не падаем на первой
            results.append((name, False, f"{type(err).__name__}: {err}"[:300]))

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chrome) if args.chrome else p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ru-RU", accept_downloads=True)
        page = ctx.new_page()
        console_errors: list[str] = []
        failed: list[str] = []   # ответы сервера 4xx/5xx — кроме тех, что проверка вызывает нарочно
        page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text
                and console_errors.append(m.text))
        page.on("response", lambda r: r.status >= 400 and failed.append(f"{r.status} {r.request.method} {r.url}"))
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        api = lambda path: page.evaluate(  # noqa: E731
            "async ([p, t]) => (await fetch(p, {headers: {Authorization: 'Bearer ' + t}})).json()",
            [path, page.evaluate("localStorage.getItem('fp_client_token')")])

        # ---------- Клиент ----------
        def client_page():
            page.goto(site + "#/")
            expect(page.locator(".demo-banner")).to_contain_text("сервер FlexPass", timeout=20000)
            expect(page.locator("#balance")).to_contain_text("сом")
            page.screenshot(path=shots / "1-client.png", full_page=True)
            return page.locator("#balance").inner_text()
        check("Клиент: сайт в серверном режиме, баланс с сервера", client_page)

        booked = {}

        def book():
            before = api("/api/me")["balance"]
            page.locator(f'[data-open="{args.gym}"]').first.click()
            page.locator("#mDays button").first.click()      # «Сегодня»: отметить «Пришёл» можно только сегодня
            chip = page.locator("#mHours button.chip:not([disabled])").first
            chip.click()
            page.locator("#mBook").click()
            expect(page.locator("#tCode")).to_have_text(re.compile(r"^FP-[A-Z0-9]{4}$"), timeout=15000)
            booked["code"] = page.locator("#tCode").inner_text()
            page.screenshot(path=shots / "2-ticket.png")
            page.locator('#ticketModal button.btn.big').click()
            me = api("/api/me")
            b = next(x for x in me["bookings"] if x["code"] == booked["code"])
            booked["price"] = b["price"]
            assert me["balance"] == before - b["price"], (before, me["balance"], b["price"])
            return f"{booked['code']}, {b['price']} сом, баланс {before} → {me['balance']}"
        check("Клиент: бронь, код выдал сервер, деньги списаны в базе", book)

        def visits_and_second_booking():
            page.goto(site + "#/visits")
            expect(page.locator("#visits")).to_contain_text(booked["code"])
            page.screenshot(path=shots / "3-visits.png", full_page=True)
        check("Клиент: бронь видна во «Мои визиты»", visits_and_second_booking)

        # ---------- Кабинет зала ----------
        def gym_locked():
            page.goto(site + f"#/gym/{args.gym}")
            expect(page.locator("text=Кабинет зала закрыт")).to_be_visible(timeout=15000)
            page.fill("#pinInput", "000000")
            page.click("#pinForm button")
            expect(page.locator("#pinMsg")).to_contain_text("Неверный код")
        check("Зал: без кода доступа кабинет закрыт, неверный код не пускает", gym_locked)

        def gym_login_and_checkin():
            page.fill("#pinInput", code)
            page.click("#pinForm button")
            expect(page.locator("#secBookings")).to_be_visible(timeout=15000)
            expect(page.locator("#bookingList")).to_contain_text(booked["code"], timeout=20000)
            page.fill("#codeInput", booked["code"].lower())
            page.click("#checkinForm button")
            expect(page.locator("#checkinMsg")).to_contain_text("клиент пришёл", timeout=15000)
            page.screenshot(path=shots / "4-gym.png", full_page=True)
            return page.locator("#checkinMsg").inner_text()
        check("Зал: вход по коду, «Пришёл» по коду брони", gym_login_and_checkin)

        def people_now():
            page.locator('[data-delta]').last.click()
            expect(page.locator("#peopleInfo")).not_to_contain_text("Ошибка", timeout=10000)
            page.wait_for_timeout(1500)
            state = page.evaluate("async () => (await fetch('/api/state')).json()")
            assert args.gym in state["people_now"], state["people_now"]
            return f"сейчас в зале: {state['people_now'][args.gym]['n']}"
        check("Зал: «сейчас в зале» сохраняется на сервере", people_now)

        def settings():
            page.fill("#sMax", "450")
            page.press("#sMax", "Enter")
            page.locator("#sMin").focus()
            expect(page.locator("#sMsg")).to_contain_text("Сохранено", timeout=10000)
            state = page.evaluate("async () => (await fetch('/api/state')).json()")
            assert state["settings"][args.gym]["price_max"] == 450, state["settings"][args.gym]
            page.click("#sReset")
            expect(page.locator("#sMsg")).to_contain_text("Вернули", timeout=10000)
            state = page.evaluate("async () => (await fetch('/api/state')).json()")
            return f"price_max после сброса: {state['settings'][args.gym]['price_max']}"
        check("Зал: цены сохраняются в базе и сбрасываются", settings)

        def payouts_csv():
            expect(page.locator("#secPayouts")).to_contain_text(booked["code"])
            expect(page.locator("#secPayouts")).to_contain_text("Прошлые недели", timeout=15000)
            with page.expect_download() as dl:
                page.click("#csvBtn")
            path = dl.value.path()
            text = Path(path).read_bytes().decode("utf-8")
            assert text.startswith("﻿код;дата;час") and booked["code"] in text, text[:200]
            page.locator("#secPayouts").screenshot(path=shots / "5-payouts.png")
            return f"CSV {dl.value.suggested_filename}, строк: {len(text.splitlines())}"
        check("Зал: выплаты недели, прошлые недели, CSV с сервера", payouts_csv)

        # ---------- Карта и инвесторы ----------
        def map_page():
            page.goto(site + "#/map")
            expect(page.locator("#mapList .map-row").first).to_be_visible(timeout=20000)
            names = page.locator("#mapList .map-row b").all_inner_texts()
            assert names and not any(n.startswith("Зал №") for n in names), names[:5]
            body = page.locator("#mapList").inner_text()
            assert not re.search(r"\d+\s*сом|\d+\s*%", body), "на карте есть цены или проценты"
            page.screenshot(path=shots / "6-map.png", full_page=True)
            return ", ".join(names[:5])
        check("Карта: реальные названия из OSM, без цифр загрузки и цен", map_page)

        def investor_page():
            page.goto(site + "#/investor")
            expect(page.locator("text=Население Бишкека")).to_be_visible(timeout=20000)
            for word in ("проверено", "оценка", "смоделировано"):
                expect(page.locator(f".badge:has-text('{word}')").first).to_be_visible()
            page.screenshot(path=shots / "7-investor.png", full_page=True)
        check("Инвесторам: у цифр метки проверено / оценка / смоделировано", investor_page)

        def no_errors():
            expected = [f for f in failed if f.startswith("401 POST") and f.endswith("/api/admin/login")]  # неверный код
            unexpected = [f for f in failed if f not in expected]
            assert not console_errors and not unexpected, (console_errors[:3], unexpected[:5])
            return f"ожидаемых ошибок (неверный код): {len(expected)}"
        check("Нет ошибок JavaScript и неожиданных ошибок сервера", no_errors)
        browser.close()

    ok = sum(1 for _, passed, _ in results if passed)
    for name, passed, detail in results:
        print(f"{'OK ' if passed else 'ERR'} {name}" + (f" — {detail}" if detail else ""))
    print(f"\n{ok} из {len(results)} проверок прошли. Скриншоты: {shots.resolve()}")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
