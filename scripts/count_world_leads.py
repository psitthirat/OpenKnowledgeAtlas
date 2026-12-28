"""Where the first and last authors of joint articles work, in every subject, from the sample of fetch_world_leads.py.

Joint = at least one author in a high-income country and one in a low- or middle-income country (China apart), and two
authors or more. Articles with more than 100 authors are left out, because the index sends only the first 100. So are
articles whose authors all have the same countries, because nobody can then tell who works where. A person with workplaces in both groups counts as "both".

Writes data/world/leads.csv, counts only, one row a subject:
  articles                        joint articles in OpenAlex (one-author articles included)
  drawn                           sampled articles that can be used: 2 to 100 authors, not all with the same countries
  first_n, first_lm, first_both   first authors with a known country; those working only in a low- or middle-income
                                  country; those with workplaces in both groups
  last_n, last_lm, last_both      the same for last authors
  authors                         how often a first author would work in a low- or middle-income country if the order were
                                  drawn by lot: the mean share of such authors, article by article
  surname                         share of articles that list authors by surname, estimated from articles with two to four
                                  authors (by chance alone 1 in 2, 1 in 6 and 1 in 24 are in that order)
  surname_se                      its standard error

Usage: python3 scripts/count_world_leads.py
"""
import collections, csv, gzip, json, math, pathlib, re, unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "data/world"
CHANCE = {2: 1 / 2, 3: 1 / 6, 4: 1 / 24}


def surname(name):
    name = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c)).lower()
    if "," in name and name.split(",")[0].strip():
        return name.split(",")[0].strip()
    parts = [p for p in re.sub(r"[^\w\s'-]", " ", name).split() if p not in ("jr", "sr", "ii", "iii", "phd", "md")]
    return parts[-1] if parts else ""


def by_surname(seen):
    """Share p of articles listed by surname, by maximum likelihood: an article of k authors is in order with p + (1 - p) / k!."""
    n = sum(a + b for a, b in seen.values())
    if n < 30:
        return None, None
    like = lambda p: sum(a * math.log(p + (1 - p) * CHANCE[k]) + b * math.log((1 - p) * (1 - CHANCE[k])) for k, (a, b) in seen.items())
    p = max((i / 1000 for i in range(0, 999)), key=like)
    info = sum((a + b) * (1 - CHANCE[k]) ** 2 / ((q := p + (1 - p) * CHANCE[k]) * (1 - q)) for k, (a, b) in seen.items())
    return p, info ** -.5


def main():
    world = json.load(open(ROOT / "dashboard/world/data/world.json"))
    group = {c["id"]: c["g"] for c in world["countries"]}
    drawn = json.load(open(SRC / "leads/drawn.json"))
    rows, long, same = [], 0, 0
    for s in world["subjects"]:
        c, share, seen, total = collections.Counter(), [], {k: [0, 0] for k in CHANCE}, 0
        for line in gzip.open(SRC / "leads" / f"{s['id']}.jsonl.gz", "rt"):
            _, cut, authors = json.loads(line)
            where = [{group.get(x, "un") for x in a[1]} for a in authors]
            total += 1
            if cut or len(authors) < 2:
                c["cut"] += cut
                continue
            assert any("lm" in w for w in where) and any("hi" in w for w in where), s["id"]
            if len({frozenset(a[1]) for a in authors}) == 1:
                c["same"] += 1
                continue
            c["drawn"] += 1
            for tag, w in (("first", where[0]), ("last", where[-1])):
                if w:
                    c[tag + "_n"] += 1
                    c[tag + "_lm"] += "lm" in w and "hi" not in w
                    c[tag + "_both"] += "lm" in w and "hi" in w
            known = [w for w in where if w]
            share.append(sum("lm" in w for w in known) / len(known))
            names = [surname(a[3]) for a in authors]
            if len(names) in CHANCE and all(names):
                seen[len(names)][0 if names == sorted(names) else 1] += 1
        assert total == drawn[s["id"]][3], s["id"]
        long += c["cut"]; same += c["same"]
        p, se = by_surname(seen)
        rows.append({"subject": s["id"], "articles": s["mix"][5], "drawn": c["drawn"], **{k: c[k] for k in ("first_n", "first_lm", "first_both", "last_n", "last_lm", "last_both")},
                     "authors": round(sum(share) / len(share), 4) if share else "", "surname": "" if p is None else round(p, 3), "surname_se": "" if p is None else round(se, 3)})
    with open(SRC / "leads.csv", "w", newline="") as f:
        w = csv.DictWriter(f, rows[0]); w.writeheader(); w.writerows(rows)
    print(len(rows), "subjects", sum(r["drawn"] for r in rows), "articles used,", long, "with more than 100 authors,", same, "with the same countries for everyone")


if __name__ == "__main__":
    main()
