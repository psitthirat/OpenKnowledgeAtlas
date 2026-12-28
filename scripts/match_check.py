"""
Correct the country of authors whom OpenAlex matched to the wrong institution.

OpenAlex matches affiliation text to an institution, and the institution gives the
country. Some matches are wrong: "MIT and NBER" went to the Moscow Institute of
Thermal Technology, and "CEPR", a European network of economists, to a Washington
centre with the same initials. This finds matches that the author's own text rules
out and writes a corrected country for them. It changes nothing in authorships.csv.

A match is corrected only when the text never mentions the institution's country and
  1. the institution's name is nowhere in the text, and the text states another country; or
  2. the name is there, but in this field the institution (a university, hospital, laboratory or
     ministry) is almost never where OpenAlex puts it: one with the same name elsewhere; or
  3. the institution is on the list of known mix-ups in data/wrong_matches.csv.
Staff of country offices (the World Bank in Nairobi) still count at the head office, as
stated on the pages, so organisations with offices abroad are left alone. So are
territories (Hong Kong, Macao, Réunion), whose coding is a separate question.

The new country is the one the text states, else the country of the first institution
the text names, else what geocode_workflow infers from the author's other papers. Where
the text describes several authors ("A is at Yale. B is at INSEAD."), only the part about
this author counts.

    python3 -m scripts.match_check --field econ     # writes data/metadata/econ/match_fixes.csv
"""
import argparse
import contextlib
import io
import os
import re
import unicodedata
from concurrent.futures import ProcessPoolExecutor

import pandas as pd

from scripts import geocode_workflow
from scripts.affiliation_country import _CAMBRIDGE_US, _GEORGIA, _PATTERNS, _US, stated_country

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST = os.path.join(REPO_ROOT, "data/wrong_matches.csv")
FIELDS = ["meded", "econ", "palli", "devecon", "hpsr"]
COLS = ["work_id", "publication_year", "author_id", "author_name", "raw_affiliation", "institution_id", "institution_name",
        "institution_type", "institution_country_code"]
TERRITORIES = {"HK", "MO", "TW", "RE", "GP", "MQ", "GF", "PR", "GU", "VI", "AS"}
# Same name, same organisation: an office, a branch or a programme abroad, not a wrong match.
OFFICES = re.compile(
    r"International|World|Global|United Nations|UNESCO|CGIAR|Africa|Europe|Latin America|Latinoamericana|Interamericano|Inter-American|"
    r"Helen Keller|Care\b.*Intern|Concern Worldwide|Oxfam|Save the Children|Mercy Corps|Pathfinder|Jhpiego|D-Tree|Pivot|GOAL|Internews|ICAP|"
    r"Deutsche Gesellschaft|Stiftung|Institut de Recherche pour|Centre National (?:de|pour) la Recherche|CAB |Futures Group|Action Contre|"
    r"Partners In Health|Flowminder|Marie Stopes|Doctors of|Red Cross Society|Children's Oncology Group|Gates Foundation|Clinton Health|"
    r"Innovations for Poverty|Brien Holden|George Institute|Swiss Tropical|IZA|Kiel Institute|Ifo Institute|RWI|Eastern Mediterranean|"
    r"Near East University|Southern African Social|Swedish House|Centers for Disease Control|Family Health|Canadian Institute for Advanced|"
    r"Études? Politiques|Etudes Politiques|Hautes Etudes Commerciales|Supérieure des Sciences Écon|Coopération et de Dével|Fund for Scientific|"
    r"Economic Research and Graduate|Estudios Macroecon|Open Society|Santé Monde|Population Services|Translational Research in Oncology|"
    r"Maíz|Maize|Developing Economies|Peace Corps|Aix-Marseille|Higher School of Economics|TBS Education|Poverty Action Lab|Supérieure du Commerce|Observatory on Health|Arab Board|Rochester Institute|Investigaciones Científicas|Rainforest Alliance|Environmental Defense|Pacific Community|Aeras|Deloitte|Aga Khan|Johns Hopkins|Cleveland Clinic|Department of the Interior|Agency for International|New Economic Thinking|Conference Board")
# Regions and cities that place an author in a country the patterns for titles do not know.
REGIONS = {
    "CA": r"Ontario|Qu[eé]bec|British Columbia|Alberta|Manitoba|Saskatchewan|Nova Scotia|New Brunswick|Newfoundland|Toronto|Montr[eé]al|Vancouver|"
          r"Ottawa|Calgary|Edmonton|\b(?:ON|QC|BC|AB|MB|SK|NS|NB)\b,?\s*(?:[A-Z]\d[A-Z]|$|\|)",
    "AU": r"New South Wales|Victoria\b|Queensland|Tasmania|\bNSW\b|\bVIC\b|\bQLD\b|Perth|Adelaide|Brisbane|Newcastle|Monash|Armidale|New England",
    "US": r"\b(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|"
          r"Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|"
          r"New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|"
          r"Virginia|Washington|Wisconsin|Wyoming)\b|\b[A-Z]{2} \d{5}\b|UK HealthCare|New England",
    "IT": r"\bLUISS\b|\bRom[ae]\b|Milano?\b|Italia",
    "GB": r"England|Scotland|Wales|Northern Ireland|Belfast|London|Oxford", "IE": r"Dublin|Cork|Galway", "CY": r"Cyprus", "IN": r"India",
    "CN": r"Hong Kong|Macau|Macao", "CH": r"Swiss|Geneva",
}
REGIONS = {code: re.compile(pattern) for code, pattern in REGIONS.items()}
COMMON = set(
    "the of and for in de la del el di da do dos des du at to a an y e et und der die das von fur university universite universidad "
    "universidade universita universitat college institute institut instituto institution school hospital center centre national "
    "department research science sciences health medical medicine technology faculty international foundation group system systems "
    "general clinic council ministry".split())
# Networks and discussion-paper series that authors list after their workplace.
NETWORKS = re.compile(r"Bureau of Economic Research|Economic Policy Research|Economic and Policy Research|Labor Economics|CESifo|Corporate Governance Institute|"
                      r"Moscow Institute of Thermal|Advanced Research")
SHORT = {
    "US": r"\bMIT\b|Massachusetts Institute|\bNYU\b|\bUCLA\b|\bUCSD\b|\bUCSF\b|\bUNC\b|UC (?:Berkeley|San Diego|Davis|Irvine|Santa \w+)|Berkeley|Harvard|Princeton|Yale|Stanford|"
          r"Columbia (?:University|Business)|Northwestern|Kellogg|Wharton|University of Pennsylvania|Penn State|Chicago Booth|University of Chicago|Duke|Cornell|Dartmouth|Tuck School|"
          r"Brown University|Caltech|Rutgers|Northeastern University|Johns Hopkins|Georgetown|Mayo Clinic|Beth Israel|Fred Hutch|Uniformed Services|Facebook|Federal Reserve|"
          r"\bIMF\b|International Monetary Fund|World Bank|Ohio State|Michigan|Minnesota|Texas|Wisconsin|Maryland|Virginia|Vanderbilt|Emory|Boston (?:University|College)|\bUSC\b|USAA|Kerr Healthcare|Vitas|International Finance Corporation|Saint Louis University|Purdue|Carnegie Mellon|Indiana University|University of Illinois|Notre Dame|Washington University|Arizona|Colorado|Iowa|Rochester|Pittsburgh|Georgia|Florida|North Carolina|Utah|Oregon|Rice University|Tulane|Babson|Bentley|Brandeis",
    "GB": r"\bLSE\b|London (?:School|Business|Bus\.)|Imperial College|\bUCL\b|University College London|University of (?:Cambridge|Oxford|Warwick|Edinburgh|Manchester|Bristol|Essex|Nottingham|Surrey|York)|"
          r"Cambridge University|Oxford|Warwick|Cass Business|Bayes Business|Queen Mary|King.s College London|Bank of England|Edinburgh|Bristol|Said Business|Saïd Business",
    "FR": r"INSEAD|Paris|Toulouse|Sciences Po|\bCREST\b|\bENSAE\b|\bCNRS\b|\bEDHEC\b|\bESSEC\b|Aix-Marseille|Polytechnique|Banque de France",
    "ES": r"\bIESE\b|Pompeu Fabra|\bUPF\b|\bCEMFI\b|\bCREI\b|\bICREA\b|Barcelona|Carlos III|Banco de España|Bank of Spain|\bIE Business",
    "IT": r"Bocconi|\bEIEF\b|Einaudi|\bLUISS\b|Bologna|Torino|Turin|Naples|Napoli|Padova|Tor Vergata|Collegio Carlo Alberto|Bank of Italy",
    "DE": r"\bECB\b|European Central Bank|Mannheim|Bonn|Munich|\bLMU\b|Goethe|Frankfurt|Bundesbank|Humboldt|Cologne|\bWHU\b|\bESMT\b|Kiel",
    "CH": r"Zurich|Zürich|Geneva|Lausanne|\bEPFL\b|\bETH\b|St\.? Gallen|Swiss|\bBIS\b|Bank for International Settlements|\bIMD\b|Lugano|Basel|Bern\b",
    "NL": r"Tilburg|Amsterdam|Erasmus|Rotterdam|Maastricht|Groningen|Utrecht|Tinbergen", "BE": r"Leuven|Louvain|\bULB\b|ECARES|Ghent|Solvay",
    "SE": r"Stockholm|Uppsala|Gothenburg|Riksbank|Lund\b|\bSIFR\b", "DK": r"Copenhagen|Aarhus", "NO": r"\bBI Norwegian|Norwegian|\bNHH\b|Oslo|Norges Bank",
    "FI": r"Helsinki|Aalto|Hanken", "PT": r"\bNova S|Lisbon|Lisboa|Católica[- ]Lisbon|Porto\b|PalCo\b", "IL": r"Tel[- ]Aviv|Hebrew University|Reichman|Herzliya|Technion|Ben[- ]Gurion|Bar[- ]Ilan",
    "CA": r"Toronto|Rotman|Concordia University|Molson School|\bCIREQ\b|British Columbia|\bUBC\b|McGill|HEC Montr|Queen.s University|Western University|Bank of Canada", "AU": r"Melbourne|Monash|\bUNSW\b|New South Wales|\bRMIT\b|Sydney|Queensland",
    "CN": r"Peking|Tsinghua|\bCEIBS\b|Fudan|Shanghai|\bCKGSB\b|Renmin", "HK": r"\bHKUST\b|Hong Kong|\bHKU\b", "SG": r"Singapore|\bNUS\b|\bNTU\b", "TW": r"Chang[- ]Gung", "AT": r"Vienna|\bWU\b", "IE": r"Dublin", "LU": r"Luxembourg", "GR": r"Athens University", "KR": r"Korea University|Seoul|\bKAIST\b", "MG": r"Madagascar|Ranomafana|Ifanadiana",
    "CO": r"[Ll]os Andes|uniandes",
}
SHORT = {code: re.compile(pattern) for code, pattern in SHORT.items()}


PLACES = {"education", "healthcare", "facility", "government"}  # companies and charities have offices abroad
SEVERAL = re.compile(r"\b(?:is|are) (?:at|with|from|in|on|the|a|an|affiliated|associate|assistant|professor)\b|orrespondence(?: to)?:", re.I)
KNOWN = {}  # institution name -> country, for institutions this field places reliably


def _plain(text):
    return re.sub(r"[^a-z0-9 ]", " ", unicodedata.normalize("NFKD", text.replace("’", " ").replace("'", " ")).encode("ascii", "ignore").decode().lower())


def names_it(name, part):
    """Whether the text contains the institution's name, or initials that can stand for it."""
    name = re.sub(r"\s*\(.*?\)", "", name)
    words = [w for w in _plain(name).split() if w not in COMMON and len(w) > 1] or _plain(name).split()
    there = set(_plain(part).split())
    if sum(w in there for w in words) >= len(words) / 2:
        return True
    letters = [w for w in re.findall(r"[A-Za-zÀ-ÿ]+", name)]
    initials = {"".join(w[0] for w in letters if w[0].isupper()),
                "".join(w[0] for w in letters if w.lower() not in ("of", "the", "for", "and", "de", "la", "in")).upper()}
    return any(len(i) >= 3 and re.search(rf"\b{re.escape(i)}\b", part) for i in initials)


def mentions(text, code):
    if code in _PATTERNS and _PATTERNS[code].search(text) or code in REGIONS and REGIONS[code].search(text):
        return True
    if code == "US":
        return bool(_US.search(text) or _GEORGIA.search(text) or _CAMBRIDGE_US.search(text))
    return code == "GE" and bool(_GEORGIA.search(text))


def workplace(text):
    """Country of the first workplace the text names, networks such as CEPR aside."""
    hits = [(m.start(), code) for code, pattern in SHORT.items() for m in [pattern.search(text)] if m]
    words = [(m.start(), m.group().lower()) for m in re.finditer(r"[^\W\d_]+", text)]
    for i, (start, _) in enumerate(words):
        for n in range(6, 1, -1):
            code = KNOWN.get(" ".join(w for _, w in words[i:i + n])) if i + n <= len(words) else None
            if code:
                hits.append((start, code))
                break
    return min(hits)[1] if hits else None


def about(author, text):
    """The part of a text on several authors that is about this one; None if it does not say; the text itself otherwise."""
    if not SEVERAL.search(text):
        return text
    surname = _plain(author).split()[-1:] or [""]
    for sentence in re.split(r"(?<=[a-z)\]])[.;] (?=[A-Z])| \| ", text):
        if len(surname[0]) > 1 and surname[0] in _plain(sentence).split():
            return sentence
    return None


def country_of(text, network):
    """The country a text gives for its author: stated, or that of the first workplace it names."""
    parts = text.split(" | ")
    said = next((s for s in ((stated_country(p) or "").strip("'") for p in parts) if s), None)
    first = workplace(parts[0]) or workplace(text)
    # "Northwestern University, NBER, and CEPR, UK": the workplace comes before the network's address
    return (first or said) if network else (said or first)


def judge(row):
    verdict = _judge_one(row)
    # "Hong Kong, China" is Hong Kong here, as OpenAlex codes its universities
    return (verdict[0], "HK") if verdict and verdict[1] == "CN" and "Hong Kong" in row[3] and "Hong Kong" not in row[0] else verdict


def _judge_one(row):
    """(reason, country) for a match the text rules out, else None. A country of None is left to inference."""
    name, kind, code, text, author, rare, listed, sure = row
    parts = text.split(" | ")
    if listed:
        own = about(author, text)
        return "listed", (country_of(own, bool(NETWORKS.search(name) or "Concordia" in name)) if own else None)
    if mentions(text, code) or OFFICES.search(name) or code in TERRITORIES:
        return None
    said = [(stated_country(p) or "").strip("'") for p in parts]
    named = [i for i, p in enumerate(parts) if names_it(name, p)]
    # "Purdue University" for Purdue University West Lafayette, where the field places it reliably
    key = next((w for w in _plain(name).split() if w not in COMMON), "")
    if sure and kind == "education" and len(key) >= 5 and key in _plain(text).split():
        return None
    if named:
        if SEVERAL.search(text) and about(author, text) != text:
            return None
        country = next((said[i] for i in named if said[i]), None) if rare and kind in PLACES else None
        return ("same name", country) if country and country != code and country not in TERRITORIES else None
    country = next((s for s in said if s), None)
    if not country or country == code or (code == "CN" and country in TERRITORIES):
        return None
    own = about(author, text)
    return "name absent", (country if own == text else country_of(own, False) if own else None)


def _stated(texts):
    return [(stated_country(t) or "").strip("'") for t in texts]


def _judge(job):
    rows, known = job
    KNOWN.update(known)
    return [judge(r) for r in rows]


def _spread(work, items, pool, n=24, extra=None):
    out = {}
    chunks = [items[i::n] for i in range(n)]
    for chunk, result in zip(chunks, pool.map(work, chunks if extra is None else [(c, extra) for c in chunks])):
        out.update(zip(chunk, result))
    return out


def listed_mask(a):
    known = pd.read_csv(LIST, keep_default_na=False)
    mask = pd.Series(False, index=a.index)
    for r in known.itertuples():
        hit = a["institution_id"].eq(r.institution_id)
        if r.only_if:
            hit &= a["raw_affiliation"].str.contains(r.only_if, regex=True)
        if r.unless:
            hit &= ~a["raw_affiliation"].str.contains(r.unless, regex=True)
        mask |= hit
    return mask


def find(field, pool):
    a = pd.read_csv(os.path.join(REPO_ROOT, "data/metadata", field, "authorships.csv"), usecols=COLS, dtype=str, keep_default_na=False)
    a["code"] = a["institution_country_code"].str.strip("'")
    a["listed"] = listed_mask(a)
    has = a["institution_id"].ne("") & a["raw_affiliation"].ne("") & a["code"].ne("")
    said = _spread(_stated, list(a.loc[has, "raw_affiliation"].unique()), pool)
    a["said"] = a["raw_affiliation"].map(said).fillna("")
    known = a[has & a["said"].ne("")]
    home = known["said"].eq(known["code"]).groupby(known["institution_id"]).mean()
    a["rare"] = a["institution_id"].map(home).le(0.1)
    a["sure"] = a["institution_id"].map(home).ge(0.8)
    ask = a[has & (a["listed"] | (a["said"].ne("") & a["said"].ne(a["code"])) | (a["said"].eq("") & a["raw_affiliation"].str.contains(" | ", regex=False)))]
    sure = known.groupby("institution_id").agg(name=("institution_name", "first"), code=("code", "first"), n=("code", "size"))
    sure = sure[(sure["n"] >= 3) & (sure.index.map(home) >= 0.8) & ~sure["name"].str.contains(NETWORKS)]
    names = {" ".join(re.findall(r"[^\W\d_]+", re.sub(r"\(.*?\)", "", r.name).lower())): r.code for r in sure.sort_values("n").itertuples(index=False)}
    names = {k: v for k, v in names.items() if len(k.split()) > 1 and set(_plain(k).split()) - COMMON}
    key = ["institution_name", "institution_type", "code", "raw_affiliation", "author_name", "rare", "listed", "sure"]
    verdict = _spread(_judge, list(ask[key].drop_duplicates().itertuples(index=False, name=None)), pool, extra=names)
    ask = ask.assign(verdict=[verdict[k] for k in ask[key].itertuples(index=False, name=None)])
    ask = ask[ask["verdict"].notna()]
    return a, ask.assign(reason=ask["verdict"].str[0], to=ask["verdict"].str[1])[["reason", "to"]]


def write(field, pool):
    a, found = find(field, pool)
    fixed = a["institution_country_code"].replace("", None).copy()
    fixed.loc[found.index] = found["to"].where(found["to"].notna(), None).replace("NA", "'NA'")
    # Rows without an institution took their country from the author's other papers. Where that came
    # from a match corrected here, infer it again.
    pairs = set(zip(a.loc[found.index, "author_id"], a.loc[found.index, "code"]))
    copied = a.index[a["institution_id"].eq("") & a["author_id"].ne("") & pd.Series([p in pairs for p in zip(a["author_id"], a["code"])], index=a.index)]
    copied = [i for i in copied if not mentions(a.at[i, "raw_affiliation"], a.at[i, "code"])]
    fixed.loc[copied] = None
    blank = fixed.isna()
    b = a.assign(institution_country_code=fixed, publication_year=a["publication_year"].astype(float))
    for c in ("raw_affiliation", "author_id", "institution_id"):
        b[c] = b[c].replace("", None)
    with contextlib.redirect_stdout(io.StringIO()):
        b = geocode_workflow.impute_country_codes(b)
    out = b.loc[found.index.union(copied), ["work_id", "author_id", "author_name", "institution_country_code"]].rename(columns={"institution_country_code": "country"})
    out["was"] = a["code"]
    out["reason"] = found["reason"].reindex(out.index).fillna("copied")
    out["inferred"] = blank.reindex(out.index)
    out = out[out["country"].fillna("").str.strip("'") != out["was"]].drop_duplicates(["work_id", "author_id", "author_name"])
    out["author_id"] = out["author_id"].fillna("")
    out["author_name"] = out["author_name"].where(out["author_id"].eq(""), "")  # the name only where there is no author id
    out.to_csv(os.path.join(REPO_ROOT, "data/metadata", field, "match_fixes.csv"), index=False)
    print(f"{field}: {len(out):,} of {len(a):,} author records corrected {out['reason'].value_counts().to_dict()}, "
          f"{int(out['inferred'].sum())} by inference, {int(out['country'].isna().sum())} left without a country", flush=True)


# The Health Professions Education page shows the data of the published article, so it stays as published.
AS_PUBLISHED = {"meded"}


def correct(authorships, field):
    """authorships with the corrected countries; unchanged for a published field or one without match_fixes.csv."""
    path = os.path.join(REPO_ROOT, "data/metadata", field, "match_fixes.csv")
    if field in AS_PUBLISHED or not os.path.exists(path):
        return authorships
    fixes = pd.read_csv(path, keep_default_na=False)
    known = authorships["author_id"].fillna("")
    who = known.where(known.ne(""), authorships["author_name"])
    keys = pd.MultiIndex.from_arrays([authorships["work_id"], who])
    fixes.index = pd.MultiIndex.from_arrays([fixes["work_id"], fixes["author_id"].where(fixes["author_id"].ne(""), fixes["author_name"])])
    new = pd.Series(fixes["country"].reindex(keys).to_numpy(), index=authorships.index)
    if int(new.notna().sum()) != len(fixes):
        raise ValueError(f"{field}: {len(fixes)} corrections, {int(new.notna().sum())} applied")
    print(f"  {int(new.notna().sum()):,} author records take a corrected country (match_fixes.csv)")
    return authorships.assign(institution_country_code=authorships["institution_country_code"].where(new.isna(), new.replace("", None)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--field", choices=FIELDS, action="append", required=True)
    with ProcessPoolExecutor(5) as workers:
        for name in parser.parse_args().field:
            write(name, workers)
