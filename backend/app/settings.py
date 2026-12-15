"""Настройки бэкенда: из переменных окружения или файла backend/.env (он не попадает в git)."""
import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
APP_DIR = BACKEND_DIR.parent                     # корень репозитория (сайт, model/, public/)
DATA_DIR = APP_DIR / "public" / "data"           # JSON, которые делает Python-модель
MODEL_DIR = APP_DIR / "model"
SECRETS_DIR = BACKEND_DIR / ".secrets"           # коды доступа залов — только на этом компьютере


def _load_env_file(path: Path) -> None:
    """Простой разбор .env (KEY=VALUE), без лишних библиотек. Переменные окружения главнее."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env_file(BACKEND_DIR / ".env")

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://flexpass@127.0.0.1:5432/flexpass")

# Собранный сайт (npm run build). Если папка есть, бэкенд отдаёт его по адресу /flexpass-bishkek/
DIST_DIR = Path(os.environ.get("FLEXPASS_DIST", str(APP_DIR / "dist")))
SITE_BASE = "/flexpass-bishkek"

# Откуда можно звать API из браузера: живой сайт на GitHub Pages и локальная разработка.
# Через туннель сайт и API на одном адресе — им CORS не нужен.
CORS_ORIGINS = [o.strip() for o in os.environ.get(
    "FLEXPASS_CORS",
    "https://aktilek-baibachaev.github.io,http://localhost:5173,http://127.0.0.1:5173",
).split(",") if o.strip()]

# Только для тестов и демонстрации: «сейчас» в Бишкеке, например 2026-12-15T14:20
FIXED_NOW = os.environ.get("FLEXPASS_NOW") or None

ADMIN_SESSION_HOURS = 12
LOGIN_ATTEMPTS = 5          # неверных кодов подряд…
LOGIN_WINDOW_MINUTES = 10   # …за это время — дальше вход для зала закрыт на это время
