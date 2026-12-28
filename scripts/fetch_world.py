"""Count every article in OpenAlex by subject, country, language and journal list.

Count queries only: no article records are downloaded. About 2,300 small requests
(roughly US$0.23 of the free daily US$1 allowance). Reads OPENALEX_API_KEY from .env
and never prints it.

Writes data/world/: subjects.json, lists.json, by_country.csv.gz (subject, list, country, n),
by_language.csv.gz (subject, list, language, n), run.json (date, filters, checks).

Usage: python3 scripts/fetch_world.py
"""
import concurrent.futures as cf, csv, datetime as dt, gzip, json, pathlib, time, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "world"
KEY = next(l.split("=", 1)[1].strip().strip("'\"") for l in open(ROOT / ".env") if l.startswith("OPENALEX_API_KEY"))
BASE = "publication_year:2015-2025,type:article"
LISTS = {
    "core": ["cwts-core"],
    "doaj": ["doaj"],
    "scielo": ["scielo"],
    "sinta": [f"sinta-s{i}" for i in range(1, 7)],
    "tci": ["tci-1", "tci-2"],
    "jpps": ["jpps-1", "jpps-2", "jpps-3"],
}


def get(path, **params):
    params = {k.replace("__", "-"): v for k, v in params.items()} | {"api_key": KEY}
    url = f"https://api.openalex.org/{path}?" + urllib.parse.urlencode(params, safe=":,|!")
    err = None
    for t in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "count-query"}), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            err = f"{e.code} {e.read()[:200].decode('utf8', 'ignore')}".replace(KEY, "***")
            if e.code in (400, 401, 403, 404):
                break
            time.sleep(1.5 + 3 * t)
        except Exception as e:  # network hiccup: try again
            err = str(e).replace(KEY, "***")
            time.sleep(1.5 + 2 * t)
    raise RuntimeError(f"{path}: {err}")


def groups(filt, by):
    """The number of articles in one count query, and its groups. OpenAlex returns the 200 largest."""
    d = get("works", filter=filt, group_by=by, per__page=200)
    return d["meta"]["count"], {g["key"].rsplit("/", 1)[-1]: g["count"] for g in d["group_by"]}


def filt(lst=None, sub=None, extra=None):
    f = [BASE]
    if lst and lst != "all":
        f.append("primary_location.source.listed_in:" + "|".join(LISTS[lst]))
    if sub:
        f.append(f"primary_topic.subfield.id:{sub}")
    return ",".join(f + ([extra] if extra else []))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    subs = []
    for page in (1, 2):
        subs += get("subfields", per__page=200, page=page, select="id,display_name,description,field,domain")["results"]
    subjects = {s["id"].rsplit("/", 1)[-1]: {"name": s["display_name"], "about": s.get("description") or "",
                "field": s["field"]["display_name"], "domain": s["domain"]["display_name"]} for s in subs}
    lists = {x["id"].rsplit("/", 1)[-1]: x for x in get("source-lists", per__page=200)["results"]}

    jobs = [(lst, sub) for lst in ["all", *LISTS] for sub in [None, *subjects]]
    country, language, totals = [], [], {}

    def one(job):
        lst, sub = job
        n, c = groups(filt(lst, sub), "authorships.countries:include_unknown")
        lang = groups(filt(lst, sub), "language:include_unknown")[1] if (lst == "all" or sub is None) else {}
        return job, n, c, lang

    with cf.ThreadPoolExecutor(12) as ex:
        for i, ((lst, sub), n, c, lang) in enumerate(ex.map(one, jobs)):
            if i % 200 == 0:
                print(i, "of", len(jobs), flush=True)
            s = sub or "ALL"
            totals[f"{lst}|{s}"] = n
            country += [(s, lst, k, v) for k, v in c.items()]
            language += [(s, lst, k, v) for k, v in lang.items()]
    # Whole-list totals must hold every country, so ask for those beyond the 200 largest one by one.
    codes = {c["id"].rsplit("/", 1)[-1] for p in (1, 2) for c in get("countries", per__page=200, page=p, select="id")["results"]}
    have = {(l, k) for s, l, k, _ in country if s == "ALL"}
    rest = [(l, c) for l in ["all", *LISTS] for c in sorted(codes) if (l, c) not in have]
    with cf.ThreadPoolExecutor(12) as ex:
        tail = ex.map(lambda a: get("works", filter=filt(a[0], extra=f"authorships.countries:{a[1]}"), per__page=1, select="id")["meta"]["count"], rest)
        country += [("ALL", l, c, n) for (l, c), n in zip(rest, tail) if n]
    unplaced = groups(filt(extra="countries_distinct_count:0"), "language:include_unknown")
    language += [("ALL", "no-country", k, v) for k, v in unplaced[1].items()]
    totals["no-country|ALL"] = unplaced[0]

    for name, rows, col in (("by_country", country, "country"), ("by_language", language, "language")):
        with gzip.open(OUT / f"{name}.csv.gz", "wt", newline="", encoding="utf-8") as f:
            w = csv.writer(f); w.writerow(["subject", "list", col, "articles"]); w.writerows(sorted(rows))
    json.dump(subjects, open(OUT / "subjects.json", "w"), indent=1, ensure_ascii=False)
    keep = ("id", "display_name", "description", "url", "list_version", "sources_count")
    json.dump({k: [{f: lists[i].get(f) for f in keep} for i in ids] for k, ids in LISTS.items()},
              open(OUT / "lists.json", "w"), indent=1, ensure_ascii=False)
    json.dump({"date": dt.date.today().isoformat(), "filter": BASE, "totals": totals}, open(OUT / "run.json", "w"), indent=1)
    print("subjects", len(subjects), "| rows", len(country), len(language), "| all", totals["all|ALL"],
          "| in a subject", sum(v for k, v in totals.items() if k.startswith("all|") and k != "all|ALL"))


if __name__ == "__main__":
    main()
