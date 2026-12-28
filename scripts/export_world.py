"""Turn the counts from fetch_world.py into the two files the world page reads.

dashboard/world/data/world.json     lists, groups, languages, countries, subjects (one row per subject and list)
dashboard/world/data/countries.json articles per country and subject, for the country panel

Groups: high-income economies; China; other low- and middle-income economies (World Bank
classes in data/world-map/country_group.csv). China is apart because its pattern differs: the
Leiden list keeps 92% of its articles and 43% of the others'.
An article counts once for every country on its author list, so country counts add up to more than articles.

Usage: .venv/bin/python scripts/export_world.py
"""
import collections, json, pathlib
import geopandas as gpd, pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC, OUT = ROOT / "data" / "world", ROOT / "dashboard" / "world" / "data"
ORDER = ["all", "core", "doaj", "scielo", "jpps", "sinta", "tci"]
ISO2_PATCH = {"XKX": "XK", "PSE": "PS", "CHI": "JE"}
# country_group.csv holds an older World Bank list. For the year to June 2027 only one country crosses
# the line drawn here (high income or not): Costa Rica. Checked against the World Bank's page, 28 Dec 2026.
GROUP_PATCH = {"CR": "hi"}
NAMES = {"KR": "South Korea", "KP": "North Korea", "RU": "Russia", "LA": "Laos", "GM": "Gambia", "BN": "Brunei", "CD": "DR Congo", "CG": "Congo",
         "CZ": "Czechia", "SZ": "Eswatini", "MK": "North Macedonia", "TR": "Türkiye", "PS": "Palestine", "TL": "Timor-Leste", "CV": "Cabo Verde"}

# Places that OpenAlex counts and the base map draws as part of another country: name, longitude, latitude (set by hand).
EXTRA = {"RE": ("Réunion", 55.53, -21.13), "GP": ("Guadeloupe", -61.40, 16.20), "GF": ("French Guiana", -53.10, 4.00), "MQ": ("Martinique", -61.02, 14.65),
         "SJ": ("Svalbard and Jan Mayen", 16.00, 78.50), "YT": ("Mayotte", 45.15, -12.82), "BQ": ("Caribbean Netherlands", -68.27, 12.18), "TK": ("Tokelau", -171.85, -9.20)}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    df = pd.read_csv(SRC / "by_country.csv.gz", keep_default_na=False, dtype={"subject": str})
    lang = pd.read_csv(SRC / "by_language.csv.gz", keep_default_na=False, dtype={"subject": str})
    run, subjects, lists = (json.load(open(SRC / f"{n}.json")) for n in ("run", "subjects", "lists"))
    years = json.load(open(SRC / "by_year.json"))  # from fetch_world_years.py
    tot = run["totals"]

    ne = gpd.read_file(ROOT / "data/world-map/ne_10m_admin_0_countries.zip", ignore_geometry=True)
    ne = ne[ne["ISO_A2_EH"] != "-99"].drop_duplicates("ISO_A2_EH").set_index("ISO_A2_EH")
    wb = pd.read_csv(ROOT / "data/world-map/country_group.csv", encoding="utf-8-sig").dropna(subset=["Code"])
    a3 = {r.ADM0_A3: i for i, r in ne.iterrows()} | {r.ISO_A3_EH: i for i, r in ne.iterrows()} | ISO2_PATCH
    group = {}
    for r in wb.itertuples():
        if r.Code in a3 and isinstance(r[4], str):
            group[a3[r.Code]] = "hi" if r[4] == "High income" else "lm"
    group["CN"] = "cn"; group |= GROUP_PATCH

    whole = df[df.subject == "ALL"]
    no_group = whole[(whole["list"] == "all") & ~whole.country.isin(group) & (whole.country != "UNKNOWN")]
    print("no World Bank class:", dict(zip(no_group.country, no_group.articles)))

    def parts(rows):
        """[high-income, China, other low and middle income, unclassified] country credits, and articles without a country."""
        c = collections.Counter()
        for k, v in zip(rows.country, rows.articles):
            c["no" if k == "UNKNOWN" else group.get(k, "un")] += v
        return [c["hi"], c["cn"], c["lm"], c["un"], c["no"]]

    table = {k: g for k, g in df.groupby(["subject", "list"])}
    empty = df.iloc[0:0]
    row = lambda s, l: [tot[f"{l}|{s}"], *parts(table.get((s, l), empty))]

    langs = {k: g.sort_values("articles", ascending=False) for k, g in lang.groupby(["subject", "list"])}
    top_langs = lambda s, n: [[a, int(b)] for a, b in zip(langs[(s, "all")].language[:n], langs[(s, "all")].articles[:n])] if (s, "all") in langs else []
    subs = []
    for s, m in subjects.items():
        if not tot[f"all|{s}"]:
            continue
        t = table[(s, "all")]; t = t[t.country != "UNKNOWN"].nlargest(10, "articles")
        subs.append({"id": s, "name": m["name"], "field": m["field"], "domain": m["domain"],
                     "n": [row(s, l) for l in ORDER], "top": [[a, int(b)] for a, b in zip(t.country, t.articles)], "lang": top_langs(s, 6)})

    unplaced = lang[lang["list"] == "no-country"].set_index("language").articles
    every = lang[(lang["list"] == "all") & (lang.subject == "ALL")].set_index("language").articles
    languages = [[k, int(v), int(unplaced.get(k, 0))] for k, v in every.sort_values(ascending=False).items() if k != "unknown"]
    english = {l: int(lang[(lang["list"] == l) & (lang.subject == "ALL") & (lang.language == "en")].articles.sum()) for l in ORDER}

    piv = whole.pivot(index="country", columns="list", values="articles").reindex(columns=ORDER).fillna(0).astype(int)
    countries = []
    for c, r in piv.iterrows():
        if c == "UNKNOWN" or r["all"] == 0:
            continue
        if c in ne.index:
            p = ne.loc[c]; name, x, y = NAMES.get(c, p.NAME_LONG), round(float(p.LABEL_X), 2), round(float(p.LABEL_Y), 2)
        elif c in EXTRA:
            name, x, y = EXTRA[c]
        else:
            raise SystemExit(f"{c} has {r['all']} articles and no place on the map: add it to EXTRA")
        countries.append({"id": c, "name": name, "g": group.get(c, "un"), "xy": [x, y], "n": [int(v) for v in r]})
    countries.sort(key=lambda d: -d["n"][0])

    meta = {"date": run["date"], "order": ORDER,
            "lists": {k: {"journals": sum(x["sources_count"] or 0 for x in v), "version": max((x["list_version"] or "" for x in v))} for k, v in lists.items()},
            "total": {l: row("ALL", l) for l in ORDER}, "english": english, "languages": languages, "years": {k: years[k] for k in ("first", "last", "articles")}, "in_journals": years["in_journals"]}
    world = {"meta": meta, "countries": countries, "subjects": subs}
    json.dump(world, open(OUT / "world.json", "w"), separators=(",", ":"), ensure_ascii=False)

    ids = [s["id"] for s in subs]
    a = df[(df["list"] == "all") & (df.subject != "ALL") & (df.country != "UNKNOWN")].pivot(index="country", columns="subject", values="articles").reindex(columns=ids).fillna(0).astype(int)
    json.dump({"subjects": ids, "n": {c: [int(v) for v in r] for c, r in a.iterrows()}}, open(OUT / "countries.json", "w"), separators=(",", ":"))

    print("subjects", len(subs), "| countries", len(countries), "| languages", len(languages))
    for l in ORDER:
        print(l, meta["total"][l], "English %.1f%%" % (100 * english[l] / meta["total"][l][0]))


if __name__ == "__main__":
    main()
