"""Общие настройки для скриптов модели: пути, даты, часы работы."""
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

# Бишкек живёт в UTC+6 круглый год (без перехода на летнее время)
BISHKEK_TZ = timezone(timedelta(hours=6))
LAT, LON = 42.87, 74.59

HOURS = list(range(7, 23))  # часы работы залов: 07:00 ... 22:00
HISTORY_DAYS = 84           # 12 недель истории
TEST_DAYS = 14              # последние 14 дней — тест
FORECAST_DAYS = 7           # прогноз: сегодня + 6 дней (неделя для тепловой карты)
SEED = 42

MODEL_DIR = Path(__file__).resolve().parent
APP_DIR = MODEL_DIR.parent
DATA_DIR = MODEL_DIR / "data"          # csv для модели
SITE_DATA_DIR = APP_DIR / "public" / "data"  # json для сайта (Vite отдаёт public/ как есть)
FIG_DIR = MODEL_DIR / "figures"

# Раздел REPORT.md, который пишет train_public.py (train.py его сохраняет при перезаписи)
PUBLIC_HEADING = "## Проверка на реальных открытых данных"


def today_bishkek(override: str | None = None) -> date:
    """Сегодняшняя дата в Бишкеке (или дата из параметра --today)."""
    if override:
        return date.fromisoformat(override)
    return datetime.now(BISHKEK_TZ).date()


def history_period(today: date) -> tuple[date, date]:
    """12 недель истории, последняя дата — вчера."""
    end = today - timedelta(days=1)
    start = end - timedelta(days=HISTORY_DAYS - 1)
    return start, end


def load_gyms() -> list[dict]:
    with open(SITE_DATA_DIR / "gyms.json", encoding="utf-8") as f:
        return json.load(f)["gyms"]


def load_map_gyms() -> list[dict]:
    """Залы для карты (точки из OpenStreetMap, параметры смоделированы). Нет файла — пустой список."""
    path = SITE_DATA_DIR / "osm_gyms.json"
    if not path.exists():
        return []
    with open(path, encoding="utf-8") as f:
        return json.load(f)["gyms"]
