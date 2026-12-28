"""Articles per year in the largest languages of the index: count queries only.

Shows where the index itself stops holding a language, which the eleven-year totals hide.
One query per language. Writes data/world/by_year.json. The key is read from .env and never printed.

Usage: python3 scripts/fetch_world_years.py
"""
import datetime, json, pathlib
from concurrent.futures import ThreadPoolExecutor
from fetch_world import get, ROOT

LANGS = ["en", "es", "id", "pt", "ru", "ja", "zh", "fr", "de", "ko", "ar", "tr", "th"]
FIRST, LAST = 2008, 2025


def years(code):
    r = get("works", filter=f"language:{code},type:article,publication_year:{FIRST}-{LAST}", group_by="publication_year")
    n = {int(g["key"]): g["count"] for g in r["group_by"]}
    return [n.get(y, 0) for y in range(FIRST, LAST + 1)]


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as pool:
        rows = dict(zip(LANGS, pool.map(years, LANGS)))
    out = {"date": datetime.date.today().isoformat(), "first": FIRST, "last": LAST, "articles": rows}
    (ROOT / "data" / "world" / "by_year.json").write_text(json.dumps(out, separators=(",", ":")))
    for k, v in rows.items():
        print(k, v)
