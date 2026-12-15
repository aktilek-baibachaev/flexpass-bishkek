"""Общие настройки тестов бэкенда.

Тесты работают с отдельной базой PostgreSQL (по умолчанию flexpass_test на этом компьютере):
    set TEST_DATABASE_URL=postgresql://flexpass:ПАРОЛЬ@127.0.0.1:5432/flexpass_test
    python -m pytest backend/tests -q
База пересоздаётся с нуля (DROP SCHEMA) — не указывайте рабочую базу.
"""
import os
import sys
from datetime import datetime
from pathlib import Path

import pytest

def _from_env_file(key: str) -> str | None:
    """TEST_DATABASE_URL из backend/.env (его пишет backend/setup.ps1)."""
    path = Path(__file__).resolve().parent.parent / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith(key + "="):
                return line.split("=", 1)[1].strip()
    return None


TEST_DB = (os.environ.get("TEST_DATABASE_URL") or _from_env_file("TEST_DATABASE_URL")
           or "postgresql://flexpass@127.0.0.1:5432/flexpass_test")
os.environ["DATABASE_URL"] = TEST_DB
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db, seed, settings, timeutil  # noqa: E402
from app.timeutil import BISHKEK  # noqa: E402

# «Сейчас» в тестах: вторник 15.12.2026, 14:20 по Бишкеку (прогноз модели есть на 15–21.12)
NOW = datetime(2026, 12, 15, 14, 20, tzinfo=BISHKEK)


@pytest.fixture(scope="session")
def codes(tmp_path_factory):
    """Чистая база + коды доступа во временной папке (настоящие коды в backend/.secrets не трогаем)."""
    assert "flexpass_test" in TEST_DB, "Тесты пересоздают базу: укажите отдельную базу flexpass_test"
    secrets_dir = tmp_path_factory.mktemp("secrets")
    settings.SECRETS_DIR = secrets_dir
    seed.CODES_FILE = secrets_dir / "access_codes.json"
    timeutil.set_now(NOW)
    with db.transaction() as conn:
        report = seed.seed(conn, NOW, reset=True)
    assert report["gyms"] == 8 and report["forecast_rows"] > 0
    import json
    return json.loads(seed.CODES_FILE.read_text(encoding="utf-8"))


@pytest.fixture()
def api(codes):
    """Клиент API на чистом состоянии: без живых клиентов, броней, отметок и сессий; настройки залов — по умолчанию."""
    from fastapi.testclient import TestClient
    from app.main import app

    timeutil.set_now(NOW)
    with db.transaction() as conn:
        conn.execute("DELETE FROM bookings WHERE NOT is_synthetic")
        conn.execute("DELETE FROM clients")
        conn.execute("DELETE FROM people_now")
        conn.execute("DELETE FROM admin_sessions")
        conn.execute("DELETE FROM login_failures")
        conn.execute("""UPDATE gyms SET price_min = default_price_min, price_max = default_price_max,
                               max_our_per_hour = default_max_our, closed_hours = '{}'""")
    with TestClient(app) as client:
        yield client
    timeutil.set_now(NOW)


@pytest.fixture()
def set_now():
    """Передвинуть «сейчас» внутри теста."""
    def _set(value: datetime):
        timeutil.set_now(value)
    yield _set
    timeutil.set_now(NOW)


def new_client(api) -> dict:
    r = api.post("/api/clients")
    assert r.status_code == 201, r.text
    data = r.json()
    data["headers"] = {"Authorization": f"Bearer {data['token']}"}
    return data


def admin_headers(api, codes, gym_id: str) -> dict:
    r = api.post("/api/admin/login", json={"gym_id": gym_id, "code": codes[gym_id]})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}
