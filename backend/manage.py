"""Команды бэкенда FlexPass. Запуск из корня репозитория:

    python backend/manage.py init-db [--reset]     создать таблицы (--reset — удалить всё и создать заново)
    python backend/manage.py seed [--reset]        наполнить базу: залы, прогноз, карта, рынок, синтетическая история
    python backend/manage.py codes                 показать коды доступа залов (только на этом компьютере)
    python backend/manage.py refresh-model         обновить прогноз: погода → синтетика → обучение → в базу
    python backend/manage.py export-static         снимок «Инвесторам» для сайта без сервера → public/data/investor.json
    python backend/manage.py serve [--port 8000]   запустить API и сайт на http://127.0.0.1:8000
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import db, ml, seed, settings, timeutil  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="FlexPass backend")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init-db")
    p.add_argument("--reset", action="store_true")
    p = sub.add_parser("seed")
    p.add_argument("--reset", action="store_true")
    p.add_argument("--no-history", action="store_true")
    sub.add_parser("codes")
    p = sub.add_parser("refresh-model")
    p.add_argument("--today")
    sub.add_parser("export-static")
    p = sub.add_parser("serve")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    if args.cmd == "init-db":
        with db.transaction() as conn:
            db.create_schema(conn, reset=args.reset)
        print("Таблицы готовы.")
    elif args.cmd == "seed":
        with db.transaction() as conn:
            report = seed.seed(conn, timeutil.now(), reset=args.reset, history=not args.no_history)
        print(json.dumps(report, ensure_ascii=False, indent=1))
        print(f"Коды доступа залов: {seed.CODES_FILE} (python backend/manage.py codes)")
    elif args.cmd == "codes":
        if not seed.CODES_FILE.exists():
            sys.exit("Кодов ещё нет: сначала python backend/manage.py seed")
        for gym_id, code in json.loads(seed.CODES_FILE.read_text(encoding="utf-8")).items():
            print(f"{gym_id}: {code}")
    elif args.cmd == "refresh-model":
        ml.refresh_model(args.today)
        with db.transaction() as conn:
            print("прогноз:", ml.load_forecasts(conn), "строк; посещаемость:", ml.load_attendance(conn), "строк")
    elif args.cmd == "export-static":
        from app import services
        with db.transaction() as conn:
            data = services.investor(conn, timeutil.now())
        path = settings.DATA_DIR / "investor.json"
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{path}: снимок на {data['as_of']}")
    elif args.cmd == "serve":
        import uvicorn
        print(f"FlexPass: http://{args.host}:{args.port}{settings.SITE_BASE}/  ·  API: /api/health  ·  документация: /docs")
        uvicorn.run("app.main:app", host=args.host, port=args.port, app_dir=str(Path(__file__).resolve().parent))


if __name__ == "__main__":
    main()
