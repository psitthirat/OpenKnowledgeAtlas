"""Draw a random sample of joint articles in every subject, to see where first and last authors work.

Joint articles here have at least one author in a high-income country and one in a low- or middle-income country
(China apart, as on the map). This one downloads records: up to 1,000 articles a subject, about 230,000 in all and
about 1.2 GB before compression (approved by the project owner, 28 Dec 2026). Affiliation texts, which can hold
e-mail addresses, are dropped as they arrive; author names are kept only on this computer, for the test of surname order.

OpenAlex takes at most 100 countries in one condition, so the 130 low- and middle-income countries are asked for in two
halves. Both are sampled at the same rate, and an article that belongs to both is kept from the first only: every joint
article then has the same chance to be drawn. The seed is fixed.

Reads OPENALEX_API_KEY from .env and never prints it. About 1,900 requests at US$0.0001, inside the free US$1 a day.
Writes data/world/leads/<subject>.jsonl.gz (not in git), one article a line:
  [id, author list cut at 100, [[position f/m/l, [countries], corresponding 0/1, name], ...]]
and data/world/leads/drawn.json: {subject: [articles in half 1, in half 2, sampling rate, kept]}.

Usage: python3 scripts/fetch_world_leads.py          (skips subjects already on disk)
"""
import concurrent.futures as cf, gzip, json, math, pathlib, sys, threading, time, urllib.error, urllib.parse, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fetch_world_who import BASE, KEY, OUT, ROOT, SUB, WHO

SIZE, SEED, PAGE, DIR = 1000, 20261228, 200, OUT / "leads"  # 200 a page is the most OpenAlex still accepts
stop, size, lock = threading.Event(), [0, 0], threading.Lock()


def get(params):
    url = "https://api.openalex.org/works?" + urllib.parse.urlencode({**params, "api_key": KEY}, safe=":,|!")
    err = None
    for t in range(7):
        if stop.is_set():
            raise RuntimeError("stopped")
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "research-sample", "Accept-Encoding": "gzip"}), timeout=120) as r:
                b = r.read()
                body = gzip.decompress(b) if r.headers.get("Content-Encoding") == "gzip" else b
            with lock:
                size[0] += len(b); size[1] += len(body)
            return json.loads(body)
        except urllib.error.HTTPError as e:
            err = f"{e.code} {e.read()[:300].decode('utf8', 'ignore').replace(KEY, '***')}"
            if e.code == 429 and float(e.headers.get("X-RateLimit-Remaining-USD") or 1) < .002:
                stop.set()
                raise RuntimeError("the day's free allowance is used up: run again after the reset")
            if e.code in (400, 401, 403, 404):
                break
            time.sleep(1.5 + 3 * t)
        except Exception as e:  # network hiccup: try again
            err = str(e).replace(KEY, "***")
            time.sleep(1.5 + 2 * t)
    raise RuntimeError(f"{params.get('filter', '')[-60:]}: {err}")


def slim(w):
    # Some records lack a position or an author: "?" and an empty name keep the row, so that the order stays right.
    return [w["id"].rsplit("/", 1)[-1], int(bool(w.get("is_authors_truncated"))),
            [[(a.get("author_position") or "?")[0], a.get("countries") or [], int(bool(a.get("is_corresponding"))),
              a.get("raw_author_name") or (a.get("author") or {}).get("display_name") or ""] for a in w.get("authorships") or []]]


def main():
    world = json.load(open(ROOT / "dashboard/world/data/world.json"))
    group = {c["id"]: c["g"] for c in world["countries"]}
    hi, lm = (sorted(c for c in group if group[c] == k) for k in ("hi", "lm"))
    halves = [lm[:70], lm[70:]]
    first = set(halves[0])
    DIR.mkdir(exist_ok=True)
    log = DIR / "drawn.json"
    drawn = json.load(open(log)) if log.exists() else {}
    frame = lambda s, h: f"{BASE},countries_distinct_count:>1,{WHO}:{'|'.join(halves[h])},{WHO}:{'|'.join(hi)},{SUB}:{s}"

    def subject(s):
        total = s["mix"][5]
        n = [get({"filter": frame(s["id"], h), "per_page": 1, "select": "id"})["meta"]["count"] for h in (0, 1)]
        rate = min(1, SIZE / total) if total else 1
        rows = {}
        for h in (0, 1):
            k = round(rate * n[h])
            for page in range(1, math.ceil(k / PAGE) + 1):
                got = get({"filter": frame(s["id"], h), "sample": k, "seed": SEED, "per_page": PAGE, "page": page, "select": "id,authorships,is_authors_truncated"})["results"]
                for w in got:
                    if h == 0 or not first & {c for a in w.get("authorships") or [] for c in a.get("countries") or []}:
                        rows[w["id"]] = slim(w)
        with gzip.open(DIR / f"{s['id']}.jsonl.gz", "wt") as f:
            f.writelines(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n" for r in rows.values())
        return s["id"], [*n, rate, len(rows)]

    todo = [s for s in world["subjects"] if s["id"] not in drawn or not (DIR / f"{s['id']}.jsonl.gz").exists()]
    print(time.strftime("%H:%M"), len(todo), "subjects to draw", flush=True)
    with cf.ThreadPoolExecutor(8) as ex:
        jobs = [ex.submit(subject, s) for s in todo]
        for i, j in enumerate(cf.as_completed(jobs), 1):
            try:
                s, v = j.result()
                drawn[s] = v
                json.dump(drawn, open(log, "w"))
            except Exception as e:
                print("missed:", str(e)[:300], flush=True)
            if i % 25 == 0:
                print(time.strftime("%H:%M"), i, "of", len(todo), f"{size[0] / 1e6:.0f} MB received, {size[1] / 1e6:.0f} MB unpacked", flush=True)
    print(time.strftime("%H:%M"), "done", len(drawn), "subjects", sum(v[3] for v in drawn.values()), "articles", flush=True)


if __name__ == "__main__":
    main()
