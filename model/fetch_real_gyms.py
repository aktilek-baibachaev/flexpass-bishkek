"""Реальные спортзалы Бишкека для карты: названия и адреса из OpenStreetMap → public/data/real_gyms.json.

Тот же запрос, что в fetch_osm_gyms.py (leisure=fitness_centre и sport=fitness в прямоугольнике Бишкека),
но сохраняем то, что есть в самой OSM: название, адрес, сайт, вид спорта. Цифр о залах здесь нет:
ни загрузки, ни цен — эти залы не наши партнёры, и данные о них мы не выдумываем.
Данные OSM: © OpenStreetMap contributors, лицензия ODbL (подпись — на карте сайта).

Запуск:  python model/fetch_real_gyms.py   (дальше: python backend/manage.py seed — карта попадёт в базу)
"""
import json
from datetime import datetime

from common import BISHKEK_TZ, SITE_DATA_DIR
from fetch_osm_gyms import DUPLICATE_M, NOT_GYMS, distance_m, gym_type, query

KIND_RU = {"gym": "тренажёрный зал", "gym_pool": "зал с бассейном", "yoga": "йога",
           "dance": "танцы", "boxing": "единоборства"}


def name_of(tags: dict) -> str | None:
    for key in ("name", "name:ru", "name:ky", "name:en", "brand"):
        if tags.get(key):
            return tags[key].strip()
    return None


def address_of(tags: dict) -> str | None:
    street, house = tags.get("addr:street"), tags.get("addr:housenumber")
    if street and house:
        return f"{street}, {house}"
    return street or tags.get("addr:full") or None


def main():
    elements = query()
    gyms, outdoor = [], 0
    for el in sorted(elements, key=lambda x: (x["type"], x["id"])):
        tags = el.get("tags", {})
        if tags.get("leisure") in NOT_GYMS:
            outdoor += 1
            continue
        lat, lon = el.get("lat", el.get("center", {}).get("lat")), el.get("lon", el.get("center", {}).get("lon"))
        if lat is None or any(distance_m((lat, lon), (g["lat"], g["lon"])) < DUPLICATE_M for g in gyms):
            continue
        name = name_of(tags)
        gyms.append({
            "osm_id": f"{el['type']}/{el['id']}",
            "name": name or "Спортзал без названия в OSM",
            "has_name": bool(name),
            "kind": KIND_RU[gym_type(tags.get("sport", ""))],
            "address": address_of(tags),
            "website": tags.get("website") or tags.get("contact:website") or tags.get("contact:instagram") or None,
            "lat": round(lat, 5), "lon": round(lon, 5),
            "connected": False,
        })
    out = {
        "source": "OpenStreetMap (Overpass API)",
        "license": "ODbL — © OpenStreetMap contributors",
        "note": "Реальные залы. Названия и адреса — как в OSM. Загрузки и цен нет: залы не подключены к FlexPass.",
        "fetched_at": datetime.now(BISHKEK_TZ).isoformat(timespec="seconds"),
        "count": len(gyms), "with_name": sum(g["has_name"] for g in gyms), "outdoor_excluded": outdoor,
        "gyms": gyms,
    }
    SITE_DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = SITE_DATA_DIR / "real_gyms.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{path}: {len(gyms)} залов, с названием {out['with_name']}")


if __name__ == "__main__":
    main()
