"""Count who writes about whom, and which countries work together, in every subject.

Count queries only: no article records are downloaded. Reads OPENALEX_API_KEY from .env and never prints it.
A title search costs US$0.001 and any other count US$0.0001, out of a free US$1 a day. When the day's
allowance runs out the script waits for the next one. Every answer is kept, so a second run asks only for what is missing.

Writes data/world/:
  about.csv.gz   subject, country, list, named, local
                 named = articles whose title names the country and whose authors have a country on record;
                 local = those with at least one author working there. Lists: all, core (Leiden).
  mix.csv.gz     subject, list, part, articles: articles with authors in two countries or more, by income group
  ties.csv.gz    subject, a, b, articles: articles written together, for each subject's largest countries
  partners.csv.gz country, partner, articles: articles across borders, all subjects together (a country's own row is its total)

Usage: python3 scripts/fetch_world_who.py [--titles] [--mix] [--ties] [--partners]     (all by default)
"""
import concurrent.futures as cf, csv, gzip, itertools, json, pathlib, sys, threading, time, urllib.error, urllib.parse, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fetch_world import BASE, KEY, LISTS, OUT, ROOT

SUB, WHO, NATIONS = "primary_topic.subfield.id", "authorships.countries", 20

# How each country is looked for in titles: its name in English, and in a few other languages written in Latin letters.
# Names that often mean something else (Jordan, Niger, Chad, Mali, Oman, Georgia, Turkey) count only in a form that is clear.
# Adjectives (Thai, Kenyan, Brazilian) are not searched.
# Titles in Thai, Arabic, Chinese or Cyrillic letters are not searched.
NAMES = {
    "AF": "Afghanistan NOT veteran NOT veterans", "AL": "Albania", "DZ": "Algeria OR Algérie", "AO": "Angola", "AR": "Argentina", "AM": "Armenia", "AZ": "Azerbaijan",
    "BD": "Bangladesh", "BY": "Belarus", "BZ": "Belize", "BJ": 'Benin NOT "Benin City" NOT "University of Benin" NOT Nigeria NOT bronze NOT bronzes', "BT": "Bhutan", "BO": "Bolivia", "BA": "Bosnia",
    "BW": "Botswana", "BR": "Brazil OR Brasil", "BF": '"Burkina Faso"', "BI": "Burundi", "CV": '"Cape Verde" OR "Cabo Verde"', "KH": "Cambodia",
    "CM": "Cameroon OR Cameroun", "CF": '"Central African Republic" OR Centrafrique', "TD": '"in Chad" OR Tchad', "CN": 'China NOT "South China Sea"', "CO": "Colombia",
    "KM": "Comoros", "CD": '"Democratic Republic of Congo" OR "Democratic Republic of the Congo" OR "DR Congo" OR "D.R. Congo" OR "République Démocratique du Congo" OR "in DRC" OR "the DRC" OR "eastern DRC"',
    "CG": '("Republic of Congo" OR "Republic of the Congo" OR "Congo Brazzaville") NOT "Democratic Republic"', "CI": '"Ivory Coast" OR "Côte d\'Ivoire"',
    "CU": "Cuba", "DJ": "Djibouti", "DO": '"Dominican Republic" OR "República Dominicana"', "EC": "Ecuador", "EG": "Egypt",
    "SV": '"El Salvador"', "GQ": '"Equatorial Guinea"', "ER": "Eritrea", "SZ": "Eswatini OR Swaziland", "ET": "Ethiopia", "FJ": "Fiji NOT ImageJ NOT image NOT images NOT software", "GA": "Gabon",
    "GM": "Gambia", "GE": '"Republic of Georgia" OR Tbilisi', "GH": "Ghana", "GD": "Grenada", "GT": "Guatemala",
    "GN": '(Guinea OR Guinée) NOT pig NOT pigs NOT fowl NOT fowls NOT grass NOT worm NOT corn NOT yam NOT savanna NOT savannah NOT gulf NOT golfe NOT Nigeria NOT Ghana NOT "Northern Guinea" NOT "Southern Guinea" NOT Equatorial NOT Équatoriale NOT Bissau NOT "New Guinea" NOT "Nouvelle Guinée"', "GW": '"Guinea Bissau"',
    "HT": "Haiti", "HN": "Honduras", "IN": "India", "ID": "Indonesia", "IR": "Iran", "IQ": "Iraq NOT veteran NOT veterans", "JM": "Jamaica", "JO": '"in Jordan" OR "from Jordan"',
    "KZ": "Kazakhstan", "KE": "Kenya", "KI": "Kiribati", "KP": '"North Korea" OR DPRK OR "Democratic People\'s Republic of Korea"', "XK": "Kosovo", "KG": "Kyrgyzstan", "LA": 'Laos OR "Lao PDR"',
    "LB": "Lebanon", "LS": "Lesotho", "LR": "Liberia", "LY": "Libya", "MG": "Madagascar", "MW": "Malawi", "MY": "Malaysia", "MV": "Maldives",
    "ML": '"in Mali" OR "from Mali" OR "of Mali" OR "northern Mali" OR "southern Mali" OR "central Mali" OR "western Mali" OR "au Mali" OR "du Mali"', "MH": '"Marshall Islands"', "MR": "Mauritania", "MU": "Mauritius",
    "MX": '(Mexico OR México) NOT "New Mexico" NOT "Gulf of Mexico"', "FM": "Micronesia", "MD": "Moldova", "MN": 'Mongolia NOT "Inner Mongolia"',
    "ME": "Montenegro", "MA": "Morocco OR Maroc", "MZ": "Mozambique OR Moçambique", "MM": "Myanmar OR Burma", "NA": "Namibia", "NP": "Nepal",
    "NI": "Nicaragua", "NE": '("in Niger" OR "from Niger" OR "au Niger") NOT "Niger Delta" NOT "Niger State"', "NG": "Nigeria", "MK": "Macedonia NOT Greece",
    "PK": "Pakistan", "PS": 'Palestine OR Gaza OR "West Bank"', "PG": '"Papua New Guinea"', "PY": "Paraguay", "PE": "Peru", "PH": "Philippines OR Pilipinas",
    "RW": "Rwanda", "WS": 'Samoa NOT "American Samoa"', "ST": '"São Tomé"', "SN": "Senegal", "RS": "Serbia", "SL": '"Sierra Leone"', "SB": '"Solomon Islands"',
    "SO": "Somalia OR Somaliland", "ZA": '"South Africa"', "SS": '"South Sudan"', "LK": '"Sri Lanka"', "LC": '("Saint Lucia" OR "St Lucia") NOT "Lake St Lucia" NOT "South Africa" NOT estuary NOT iSimangaliso', "SD": 'Sudan NOT "South Sudan" NOT dye NOT dyes NOT azo NOT black NOT red NOT orange NOT chili NOT chilli NOT spices NOT savanna NOT savannah NOT grass NOT "Sudan I" NOT "Sudan II" NOT "Sudan III" NOT "Sudan IV"',
    "SR": "Suriname", "SY": "Syria", "TJ": "Tajikistan", "TZ": "Tanzania OR Zanzibar", "TH": "Thailand", "TL": '"Timor Leste" OR "East Timor"', "TG": "Togo",
    "TO": "Tonga", "TN": "Tunisia OR Tunisie", "TM": "Turkmenistan", "TV": "Tuvalu", "UG": "Uganda", "UA": "Ukraine", "UZ": "Uzbekistan", "VU": "Vanuatu",
    "TR": '(Turkey OR Türkiye OR "Türkiye\'de" OR "Türkiye\'nin" OR "Türkiye\'deki") NOT turkeys NOT poults NOT poult NOT hens NOT toms NOT broiler NOT broilers NOT poultry NOT meat NOT breast NOT "wild turkey" NOT vulture NOT vultures NOT semen',
    "VE": "Venezuela", "VN": '(Vietnam OR "Viet Nam") NOT veteran NOT veterans', "YE": "Yemen", "ZM": "Zambia", "ZW": "Zimbabwe",
    # high-income economies
    "AU": "Australia", "AT": "Austria", "BS": "Bahamas", "BH": "Bahrain", "BB": "Barbados", "BE": "Belgium", "BN": "Brunei", "BG": "Bulgaria", "CA": "Canada",
    "CL": "Chile NOT pepper NOT peppers", "CR": '"Costa Rica"', "HR": "Croatia", "CY": "Cyprus", "CZ": '"Czech Republic" OR Czechia', "DK": "Denmark", "EE": "Estonia", "FI": "Finland",
    "FR": "France", "DE": "Germany OR Deutschland", "GR": "Greece", "GY": 'Guyana NOT "French Guyana"', "HK": '"Hong Kong"', "HU": "Hungary", "IS": "Iceland",
    "IE": 'Ireland NOT "Northern Ireland"', "IL": "Israel", "IT": "Italy OR Italia", "JP": "Japan", "KR": 'Korea NOT "North Korea" NOT "Democratic People\'s Republic"', "KW": "Kuwait", "LV": "Latvia",
    "LT": "Lithuania", "LU": "Luxembourg", "MO": "Macao OR Macau", "MT": "Malta", "NL": "Netherlands", "NZ": '"New Zealand"', "NO": "Norway NOT spruce NOT rat NOT rats NOT lobster NOT maple",
    "OM": '"in Oman" OR "Sultanate of Oman"', "PA": 'Panama NOT "Panama disease"', "PL": "Poland", "PT": "Portugal", "PR": '"Puerto Rico"', "QA": "Qatar", "RO": "Romania", "RU": "Russia",
    "SA": '"Saudi Arabia"', "SC": "Seychelles", "SG": "Singapore", "SK": "Slovakia", "SI": "Slovenia", "ES": "Spain OR España", "SE": "Sweden", "CH": "Switzerland",
    "TW": "Taiwan", "TT": "Trinidad", "AE": '"United Arab Emirates" OR UAE', "GB": '("United Kingdom" OR UK OR Britain OR England OR Scotland OR Wales) NOT "New South Wales" NOT "New England"',
    "US": '"United States" OR USA', "UY": "Uruguay",
    # small states and territories
    "DM": '"Commonwealth of Dominica" OR "in Dominica"', "VC": '"Saint Vincent and the Grenadines" OR "St Vincent and the Grenadines"', "RE": '"Reunion Island" OR "île de la Réunion" OR "à La Réunion"',
    "GP": "Guadeloupe", "MQ": "Martinique", "YT": "Mayotte", "GF": '"French Guiana" OR "French Guyana" OR Guyane', "NC": '"New Caledonia" OR "Nouvelle Calédonie"', "PF": '"French Polynesia" OR "Polynésie française" OR Tahiti',
    "PM": '"Saint Pierre and Miquelon" OR "Saint-Pierre-et-Miquelon"', "WF": '"Wallis and Futuna" OR "Wallis-et-Futuna"', "MC": "Monaco", "KN": '"Saint Kitts" OR "St Kitts"', "GL": "Greenland NOT halibut", "SJ": "Svalbard",
    "LI": "Liechtenstein", "FO": '"Faroe Islands" OR "Faeroe Islands"', "GU": "Guam", "CW": "Curaçao", "AG": '"Antigua and Barbuda" OR Barbuda', "GI": 'Gibraltar NOT "Strait of Gibraltar"', "SX": '"Sint Maarten" OR "St Maarten"',
    "VI": '"US Virgin Islands" OR "U.S. Virgin Islands" OR "United States Virgin Islands"', "VG": '"British Virgin Islands"', "SM": '"San Marino"', "BM": "Bermuda NOT grass NOT bermudagrass", "AD": "Andorra", "JE": '"in Jersey"', "GG": '"in Guernsey"',
    "KY": '"Cayman Islands"', "FK": '"Falkland Islands" OR Falklands OR Malvinas', "PW": "Palau", "BQ": 'Bonaire OR "Sint Eustatius"', "AW": "Aruba", "TC": '"Turks and Caicos"', "MS": '"in Montserrat" OR "Soufrière Hills"', "AS": '"American Samoa"',
    "MP": '"Northern Mariana Islands" OR Saipan', "IM": '"Isle of Man"', "VA": '"Vatican City"', "CK": '"Cook Islands"', "AI": '"in Anguilla" NOT eel NOT eels', "NU": "Niue", "AX": '"Åland Islands" OR Åland', "SH": '"Saint Helena" OR "St Helena"', "NR": "Nauru", "TK": "Tokelau", "PN": "Pitcairn",
    # not searched: Antarctica (no country), Saint-Martin and Saint-Barthélemy (mostly other things in titles)
}

CACHE = OUT / "who_answers.jsonl"
kept, lock, pause = {}, threading.Lock(), threading.Lock()
if CACHE.exists():
    kept = {tuple(k): v for k, v in map(json.loads, open(CACHE))}


def ask(filt, by):
    """{key: articles} for one count query. OpenAlex returns the 200 largest groups."""
    if (filt, by) in kept:
        return kept[(filt, by)]
    url = "https://api.openalex.org/works?" + urllib.parse.urlencode({"filter": filt, "group_by": by, "per-page": 200, "api_key": KEY}, safe=":,|!")
    err = None
    for t in range(9):
        with pause:
            pass  # another thread is waiting for the next day's allowance
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "count-query"}), timeout=90) as r:
                d = json.load(r)
            out = {g["key"].rsplit("/", 1)[-1]: g["count"] for g in d["group_by"]}
            with lock:
                kept[(filt, by)] = out
                with open(CACHE, "a") as f:
                    f.write(json.dumps([[filt, by], out], ensure_ascii=False) + "\n")
            return out
        except urllib.error.HTTPError as e:
            body = e.read()[:300].decode("utf8", "ignore").replace(KEY, "***")
            err = f"{e.code} {body}"
            if e.code == 429 and float(e.headers.get("X-RateLimit-Remaining-USD") or 1) < .002:
                if pause.acquire(blocking=False):
                    try:
                        wait = int(e.headers.get("X-RateLimit-Reset") or 3600) + 30
                        print(f"{time.strftime('%H:%M')} allowance used up, next one in {wait // 60} min", flush=True)
                        time.sleep(wait)
                    finally:
                        pause.release()
                continue
            if e.code in (400, 401, 403, 404):
                break
            time.sleep(1.5 + 3 * t)
        except Exception as e:  # network hiccup: try again
            err = str(e).replace(KEY, "***")
            time.sleep(1.5 + 2 * t)
    raise RuntimeError(f"{filt}: {err}")


def by_subject(filt, ids):
    """Articles per subject, complete: a second question brings the subjects beyond the 200 largest."""
    out = dict(ask(filt, SUB))
    if len(out) >= 200:
        rest = [i for i in ids if i not in out]
        for i in range(0, len(rest), 100):
            out |= ask(f"{filt},{SUB}:" + "|".join(rest[i:i + 100]), SUB)
    return {s: n for s, n in out.items() if s in ids}


def save(name, head, rows):
    with gzip.open(OUT / name, "wt", newline="") as f:
        w = csv.writer(f); w.writerow(head); w.writerows(rows)
    print(time.strftime("%H:%M"), name, len(rows), "rows", flush=True)


def titles(ids, group):
    core = ",primary_location.source.listed_in:" + "|".join(LISTS["core"])
    order = [(c, l) for l in ("all", "core") for c in NAMES if group[c] in ("cn", "lm")] + [(c, "all") for c in NAMES if group[c] not in ("cn", "lm")]

    def one(job):
        c, l = job
        f = BASE + (core if l == "core" else "") + f",display_name.search.exact:({NAMES[c]})"
        named = by_subject(f + ",countries_distinct_count:>0", ids)
        return job, named, by_subject(f + f",{WHO}:{c}", ids) if named else {}

    rows = []
    with cf.ThreadPoolExecutor(8) as ex:
        for i, ((c, l), named, local) in enumerate(ex.map(one, order)):
            rows += [(s, c, l, n, local.get(s, 0)) for s, n in named.items()]
            if i % 40 == 0:
                print(time.strftime("%H:%M"), "titles", i, "of", len(order), flush=True)
    save("about.csv.gz", ["subject", "country", "list", "named", "local"], rows)


def mix(ids, group):
    """Articles across borders: with a high-income country, with a low- or middle-income one (China apart), or both."""
    hi, lm = (sorted(c for c, g in group.items() if g == k) for k in ("hi", "lm"))
    half = [lm[:70], lm[70:]]
    any_ = lambda codes: f",{WHO}:" + "|".join(codes)
    assert len(hi) <= 100 and len(half[1]) <= 100, (len(hi), len(lm))
    rows = []
    for l in ("all", "core"):
        b = BASE + (",primary_location.source.listed_in:" + LISTS["core"][0] if l == "core" else "") + ",countries_distinct_count:>1"
        parts = {"all": b, "hi": b + any_(hi), "cn": b + any_(["CN"]), "hi+cn": b + any_(hi) + any_(["CN"])}
        for tag, extra in (("lm", ""), ("lm+hi", any_(hi)), ("lm+cn", any_(["CN"])), ("lm+hi+cn", any_(hi) + any_(["CN"]))):
            parts |= {tag + "/1": b + any_(half[0]) + extra, tag + "/2": b + any_(half[1]) + extra, tag + "/12": b + any_(half[0]) + any_(half[1]) + extra}
        with cf.ThreadPoolExecutor(8) as ex:
            got = dict(zip(parts, ex.map(lambda f: by_subject(f, ids), parts.values())))
        for s in ids:
            v = {k: got[k].get(s, 0) for k in ("all", "hi", "cn", "hi+cn")}
            for tag in ("lm", "lm+hi", "lm+cn", "lm+hi+cn"):  # either half of the list, not counted twice
                v[tag] = got[tag + "/1"].get(s, 0) + got[tag + "/2"].get(s, 0) - got[tag + "/12"].get(s, 0)
            rows += [(s, l, k, n) for k, n in v.items()]
    save("mix.csv.gz", ["subject", "list", "part", "articles"], rows)


def ties(ids):
    """One question per pair of countries gives the pair's articles in every subject, so about 1,400 questions cover them all."""
    top = {s: [] for s in ids}
    for r in csv.DictReader(gzip.open(OUT / "by_country.csv.gz", "rt")):
        if r["list"] == "all" and r["subject"] in top and r["country"] != "UNKNOWN":
            top[r["subject"]].append((int(r["articles"]), r["country"]))
    need = {}
    for s in ids:
        for a, b in itertools.combinations(sorted(c for n, c in sorted(top[s], reverse=True)[:NATIONS] if n >= 20), 2):
            need.setdefault((a, b), []).append(s)
    rows = []
    with cf.ThreadPoolExecutor(8) as ex:
        for i, ((a, b), d) in enumerate(zip(need, ex.map(lambda p: by_subject(f"{BASE},{WHO}:{p[0]},{WHO}:{p[1]}", need[p]), need))):
            rows += [(s, a, b, d[s]) for s in need[(a, b)] if d.get(s)]
            if i % 300 == 0:
                print(time.strftime("%H:%M"), "ties", i, "of", len(need), flush=True)
    save("ties.csv.gz", ["subject", "a", "b", "articles"], rows)


def partners(codes):
    rows = []
    with cf.ThreadPoolExecutor(8) as ex:
        for c, d in zip(codes, ex.map(lambda c: ask(f"{BASE},countries_distinct_count:>1,{WHO}:{c}", WHO), codes)):
            rows += [(c, k, n) for k, n in d.items()]
    save("partners.csv.gz", ["country", "partner", "articles"], rows)


def main():
    world = json.load(open(ROOT / "dashboard/world/data/world.json"))  # subjects with articles, and each country's income group
    group = {c["id"]: c["g"] for c in world["countries"]}
    ids = [s["id"] for s in world["subjects"]]
    todo = set(sys.argv[1:]) or {"--titles", "--mix", "--ties", "--partners"}
    if "--mix" in todo:
        mix(ids, group)
    if "--partners" in todo:
        partners(list(group))
    if "--titles" in todo:
        titles(ids, group)
    if "--ties" in todo:
        ties(ids)


if __name__ == "__main__":
    main()
