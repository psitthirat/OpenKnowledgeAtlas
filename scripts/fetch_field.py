"""
Fetch and clean one field: the same steps as section 2 of the older field
notebooks, as a command that can be stopped and resumed.

    python3 -m scripts.fetch_field fetch --field devecon   # OpenAlex -> output/scraped/<field>/
    python3 -m scripts.fetch_field pending --field devecon # list what has no country yet, to label and merge
    python3 -m scripts.fetch_field clean --field devecon   # -> data/metadata/<field>/

fetch keeps the full OpenAlex record of every work (output/scraped/<field>/raw/,
one compressed file per journal), so a new variable does not need a new
download. A journal that is already there is not fetched again.
"""
import argparse
import contextlib
import gzip
import io
import json
import re
import sys
from pathlib import Path

import pandas as pd

from scripts import geocode_workflow, scrp_article
from scripts.affiliation_country import stated_country

ROOT = Path(__file__).resolve().parent.parent
START_DATE, END_DATE = "2015-01-01", "2026-06-30"
# Some affiliation fields hold only an e-mail address. A university address still tells the
# country; it is read here instead of being saved to the shared crosswalk, which is public.
EMAIL = re.compile(r"@[\w.-]*?\.(edu|ac\.uk|[a-z]{2})(?![\w.])", re.I)
EMAIL_COUNTRY = {"edu": "US", "ac.uk": "GB", "uk": "GB"}
PERSONAL_MAIL = re.compile(r"@(?:gmail|hotmail|yahoo|outlook|live|icloud|aol)\.", re.I)
WORK_TYPES = ["article", "review", "book-chapter", "editorial", "conference-abstract"]


def journals(field):
    j = pd.read_csv(ROOT / "data/source_id.csv")
    return j[j["group"] == field]


def fetch(field):
    raw = ROOT / "output/scraped" / field / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    for source_id, name in zip(journals(field)["id"], journals(field)["source"]):
        path = raw / f"{source_id}.jsonl.gz"
        if path.exists():
            continue
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                works = scrp_article.retrieve_journal_works(source_id, START_DATE, END_DATE)
        except Exception as error:  # its message can contain the request address, key included
            sys.exit(f"{name}: request failed ({type(error).__name__}). Run the command again to resume.")
        tmp = path.with_suffix(".tmp")
        with gzip.open(tmp, "wt") as f:
            for work in works:
                f.write(json.dumps(work) + "\n")
        tmp.rename(path)
        print(f"{len(works):6d}  {name}", flush=True)


def tables(field):
    """The works and authorship tables, one row per work and one per author and institution."""
    works, authorships = [], []
    for source_id in journals(field)["id"]:
        with gzip.open(ROOT / "output/scraped" / field / "raw" / f"{source_id}.jsonl.gz", "rt") as f:
            w, a = scrp_article.flatten_works([json.loads(line) for line in f])
        works.append(w)
        authorships.append(a)
    works = pd.concat(works, ignore_index=True)
    a = pd.concat(authorships, ignore_index=True)
    # Namibia's code is NA, which pandas reads as "missing" from any CSV. The older
    # fields store it with quotes and the export scripts strip them, so do the same.
    a["institution_country_code"] = a["institution_country_code"].replace("NA", "'NA'")
    a["raw_affiliation"] = a["raw_affiliation"].replace("", None)
    print(f"{len(works):,} works fetched: {works['work_type'].value_counts().to_dict()}")
    works = works[works["work_type"].isin(WORK_TYPES)]
    a = a[a["work_id"].isin(works["work_id"])]
    # The network counts one country per author and work: the first institution listed.
    a = a.drop_duplicates(subset=["work_id", "author_id"]).reset_index(drop=True)
    print(f"{len(works):,} works kept, {a['work_id'].nunique():,} of them with an author record")
    return works, a


def email_country(text):
    if not isinstance(text, str) or PERSONAL_MAIL.search(text):
        return None
    found = EMAIL.search(text)
    if not found:
        return None
    ending = found.group(1).lower()
    return EMAIL_COUNTRY.get(ending, ending.upper())


def pending(field):
    _, a = tables(field)
    a = a[~a["raw_affiliation"].str.contains("@", na=False)]
    for kind in ("institution", "affiliation"):
        geocode_workflow.export_pending(a, kind, field)
    # Fill in what the text itself states; the rest is for a person to label.
    path = Path(geocode_workflow.PENDING_DIR) / f"geocode_affiliation_{field}.csv"
    rows = pd.read_csv(path)
    rows["institution_country_code"] = rows["raw_affiliation"].map(stated_country)
    rows.to_csv(path, index=False)
    print(f"{rows['institution_country_code'].notna().sum():,} of {len(rows):,} affiliations state a country")


def clean(field):
    works, a = tables(field)
    a["institution_country_code"] = a["institution_country_code"].fillna(a["raw_affiliation"].map(email_country))
    out = ROOT / "data/metadata" / field
    out.mkdir(parents=True, exist_ok=True)
    works.to_csv(out / "works.csv", index=False)
    geocode_workflow.impute_country_codes(a).to_csv(out / "authorships.csv", index=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["fetch", "pending", "clean"])
    parser.add_argument("--field", required=True)
    args = parser.parse_args()
    {"fetch": fetch, "pending": pending, "clean": clean}[args.step](args.field)
