"""Turn the counts from fetch_world.py into the two files the world page reads.

dashboard/world/data/world.json     lists, groups, languages, countries, subjects (one row per subject and list)
dashboard/world/data/countries.json articles per country and subject, titles that name it, partner countries, for the country panel
dashboard/world/data/ties.json      which countries write together in each subject, for the drawing in the subject panel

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
# Subjects that list authors by surname at least this often say nothing about who led. The same line as 65% of two-author
# articles in surname order, used in the earlier five studies.
SURNAME = .3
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


def who(subs, group):
    """Who writes about whom and who works with whom, from fetch_world_who.py. Adds to each subject:
    who   [articles naming a country of the group, those with an author there] for high-income, China, other low and middle
          income, then the last two again inside the Leiden core list
    about the low- and middle-income countries (China apart) named most: [country, naming it, with an author there]
    mix   articles across borders: [all, high-income countries only, high-income with others, no high-income country,
          with a low- or middle-income country (China apart), those of them that also have a high-income country]
    """
    a = pd.read_csv(SRC / "about.csv.gz", keep_default_na=False, dtype={"subject": str})
    a["g"] = a.country.map(group)
    assert (a.local <= a.named).all(), "more authors there than titles naming the place"
    cell = a.groupby(["subject", "list", "g"])[["named", "local"]].sum()
    pair = lambda *k: [int(v) for v in cell.loc[k]] if k in cell.index else [0, 0]
    low = {s: t.nlargest(6, "named") for s, t in a[(a["list"] == "all") & (a.g == "lm") & (a.named >= 30)].groupby("subject")}
    m = pd.read_csv(SRC / "mix.csv.gz", dtype={"subject": str}); m = m[m["list"] == "all"].pivot(index="subject", columns="part", values="articles")
    for s in subs:
        i, v = s["id"], m.loc[s["id"]]
        s["who"] = [pair(i, "all", "hi"), pair(i, "all", "cn"), pair(i, "all", "lm"), pair(i, "core", "cn"), pair(i, "core", "lm")]
        s["about"] = [[c, int(n), int(l)] for c, n, l in low[i][["country", "named", "local"]].itertuples(index=False)] if i in low else []
        both = v["lm+hi"] + v["hi+cn"] - v["lm+hi+cn"]
        s["mix"] = [int(x) for x in (v["all"], v["hi"] - both, both, v["all"] - v["hi"], v["lm"], v["lm+hi"])]
        assert min(s["mix"]) >= 0, i

    # The page compares the two lists, so both must have been asked about the same countries, and it says in words
    # that the gap is in one area only: stop when the numbers no longer say so.
    asked = lambda l: set(a[(a["list"] == l) & a.g.isin(["cn", "lm"])].country)
    assert len(asked("all") - asked("core")) <= 8, sorted(asked("all") - asked("core"))
    by = {}
    for s in subs:
        for i in (2, 4):
            by.setdefault((s["domain"], i), []).append(s["who"][i])
    share = {k: sum(x[1] for x in v) / sum(x[0] for x in v) for k, v in by.items()}
    gap = {d: 100 * (share[(d, 2)] - share[(d, 4)]) for d, i in share if i == 2}
    print("local authors, all minus Leiden, in points:", {d: round(x, 1) for d, x in gap.items()})
    assert gap["Social Sciences"] > 4 and all(.5 < x < 2.5 for d, x in gap.items() if d != "Social Sciences"), gap

    t = pd.read_csv(SRC / "ties.csv.gz", keep_default_na=False, dtype={"subject": str})
    ties = {}
    for i, d in t.groupby("subject"):
        d = d.nlargest(40, "articles")
        ties[i] = [[x, y, int(n)] for x, y, n in d[["a", "b", "articles"]].itertuples(index=False)]
    json.dump(ties, open(OUT / "ties.json", "w"), separators=(",", ":"))

    about = {}
    for c, d in a.groupby("country"):
        x, y = d[d["list"] == "all"], d[d["list"] == "core"]
        few = x[x.named >= 100].assign(p=lambda q: q.local / q.named).nsmallest(6, "p")
        about[c] = {"all": [int(x.named.sum()), int(x.local.sum())], "core": [int(y.named.sum()), int(y.local.sum())],
                    "few": [[s, int(n), int(l)] for s, n, l in few[["subject", "named", "local"]].itertuples(index=False)]}
    p = pd.read_csv(SRC / "partners.csv.gz", keep_default_na=False)
    partners = {}
    for c, d in p.groupby("country"):
        total = int(d[d.partner == c].articles.sum())
        partners[c] = [total, [[k, int(n)] for k, n in d[d.partner != c].nlargest(8, "articles")[["partner", "articles"]].itertuples(index=False)]]
    return about, partners


def leads(subs):
    """Where first and last authors of joint articles work, from count_world_leads.py. Adds to each subject:
    lead  [first authors with a known country, only in low- and middle-income countries (China apart), in both groups,
          the same three for last authors, share of all authors who work there, articles used, joint articles],
          "abc" where authors are listed by surname, or null for fewer than 100 articles.
    Returns shares for the four areas and for all subjects: [all authors, first, last], each subject weighted by its joint articles.
    """
    t = pd.read_csv(SRC / "leads.csv", dtype={"subject": str}).set_index("subject")
    assert set(t.index) == {s["id"] for s in subs}
    for s in subs:
        r = t.loc[s["id"]]
        s["lead"] = None if r.drawn < 100 else "abc" if r.surname >= SURNAME else [int(r[k]) for k in ("first_n", "first_lm", "first_both", "last_n", "last_lm", "last_both")] + [round(float(r.authors), 3), int(r.drawn), int(r.articles)]

    def together(v):
        w = [s["lead"][8] for s in v]
        mean = lambda f: round(sum(a * f(s["lead"]) for a, s in zip(w, v)) / sum(w), 4)
        return [mean(lambda x: x[6]), mean(lambda x: (x[1] + x[2]) / x[0]), mean(lambda x: (x[4] + x[5]) / x[3])]
    told = [s for s in subs if isinstance(s["lead"], list)]
    out = {"ALL": together(told)} | {d: together([s for s in told if s["domain"] == d]) for d in sorted({s["domain"] for s in subs})}
    # The page says this in words: more first authors and fewer last authors than their share of all authors,
    # and the smallest gap between the two in the social sciences. Stop when the numbers no longer say so.
    print("joint articles, share working in low- and middle-income countries [all authors, first, last]:", out)
    assert all(l + .02 < a < f - .02 for d, (a, f, l) in out.items() if d != "Social Sciences"), out
    assert min(out, key=lambda d: out[d][1] - out[d][2]) == "Social Sciences", out
    # ... and that surname order is a habit of mathematics, physics and the theory of computing.
    assert {s["field"] for s in subs if s["lead"] == "abc"} <= {"Mathematics", "Physics and Astronomy", "Computer Science"}
    return {"areas": out, "joint": int(t.articles.sum()), "used": int(sum(s["lead"][7] for s in told)), "surname": sum(s["lead"] == "abc" for s in subs), "few": sum(s["lead"] is None for s in subs)}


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

    about, partners = who(subs, group)
    lead = leads(subs)
    for c in countries:  # titles that name the country, and those with an author there
        if c["id"] in about:
            c["ab"] = about[c["id"]]["all"]
        if c["id"] in partners:  # articles shared with another country are a part of the country's articles
            assert partners[c["id"]][0] <= c["n"][0], (c["id"], partners[c["id"]][0], c["n"][0])
    meta = {"date": run["date"], "order": ORDER,
            "lists": {k: {"journals": sum(x["sources_count"] or 0 for x in v), "version": max((x["list_version"] or "" for x in v))} for k, v in lists.items()},
            "total": {l: row("ALL", l) for l in ORDER}, "english": english, "languages": languages, "years": {k: years[k] for k in ("first", "last", "articles")}, "in_journals": years["in_journals"], "lead": lead}
    world = {"meta": meta, "countries": countries, "subjects": subs}
    json.dump(world, open(OUT / "world.json", "w"), separators=(",", ":"), ensure_ascii=False)

    ids = [s["id"] for s in subs]
    a = df[(df["list"] == "all") & (df.subject != "ALL") & (df.country != "UNKNOWN")].pivot(index="country", columns="subject", values="articles").reindex(columns=ids).fillna(0).astype(int)
    json.dump({"subjects": ids, "n": {c: [int(v) for v in r] for c, r in a.iterrows()}, "about": about, "partners": partners}, open(OUT / "countries.json", "w"), separators=(",", ":"))

    print("subjects", len(subs), "| countries", len(countries), "| languages", len(languages))
    for l in ORDER:
        print(l, meta["total"][l], "English %.1f%%" % (100 * english[l] / meta["total"][l][0]))


if __name__ == "__main__":
    main()
