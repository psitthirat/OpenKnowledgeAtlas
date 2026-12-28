"""
Export the two authorship-position measures added in December 2026:

  lead   who leads: how often a country's (or income group's) papers have a
         first or last author based there, and who holds those positions on
         papers that join high-income and other countries
  place  who writes about whom: papers whose title names a country, and whether
         anyone based in that country is among the authors

Both come from the metadata already saved in data/metadata/<field>/; nothing is
fetched. Output: archive/five-fields/<field>/extra.js (window.DASHBOARD_EXTRA). The
original archive/five-fields/<field>/data.js is read by nothing here and never written.

Run from the project root:
    python3 -m scripts.export_extra_metrics --field meded
"""
import argparse
import json
import os
import unicodedata

import geopandas as gpd
import pandas as pd

from scripts import match_check
from scripts.affiliation_country import stated_country
from scripts.export_dashboard_data import ISO2_PATCH, LATEST_FULL_YEAR
from scripts.title_places import places

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Above this share of two-author papers in surname order (chance gives 0.5), order says little about who led.
ALPHABETICAL = 0.65
# A journal must also pass on three-author papers (chance gives 0.17), so that a journal with few
# two-author papers is not set aside by luck.
ALPHABETICAL_THREE = 1 / 3
# The test with the country authors state is published where it moves a group of 100 or more titles this much.
STATED_GAP = 0.03
INCOME_ORDER = ["High income", "Upper middle income", "Lower middle income", "Low income"]


def load_income_groups():
    world = gpd.read_file(os.path.join(REPO_ROOT, "data/world-map/ne_10m_admin_0_countries.zip"), ignore_geometry=True)
    inc = pd.read_csv(os.path.join(REPO_ROOT, "data/world-map/country_group.csv"))
    inc = inc.merge(world[["ADM0_A3", "ISO_A2_EH"]], how="left", left_on="Code", right_on="ADM0_A3")
    inc["ISO_A2_EH"] = inc["ISO_A2_EH"].fillna(inc["Code"].map(ISO2_PATCH))
    return inc.dropna(subset=["ISO_A2_EH"]).drop_duplicates("ISO_A2_EH").set_index("ISO_A2_EH")


def surname(name):
    parts = unicodedata.normalize("NFKD", str(name)).split()
    return parts[-1].lower() if parts else ""


def main(field):
    inc = load_income_groups()
    base = os.path.join(REPO_ROOT, "data/metadata", field)
    works = pd.read_csv(os.path.join(base, "works.csv"), usecols=["work_id", "title", "journal_name"])
    # keep_default_na=False: pandas would otherwise read Namibia's code, NA, as "missing"
    a = pd.read_csv(
        os.path.join(base, "authorships.csv"), keep_default_na=False,
        usecols=["work_id", "publication_year", "author_id", "author_name", "author_position",
                 "is_corresponding", "institution_country_code", "raw_affiliation"],
    )
    a = match_check.correct(a, field)
    a["iso"] = a["institution_country_code"].fillna("").str.strip("'")
    a["year"] = a["publication_year"].astype(float).astype(int)
    a = a[a["year"] <= LATEST_FULL_YEAR + 1]
    a["group"] = a["iso"].map(inc["Income group"])
    a["hi"] = a["group"].eq("High income")
    a["known"] = a["group"].notna()
    works = works[works["work_id"].isin(a["work_id"])].drop_duplicates("work_id")

    n_authors = a.groupby("work_id").size()
    multi = set(n_authors[n_authors > 1].index)
    first = a[a["author_position"] == "first"]
    # On a single-author paper the only author is "first"; "last" means last of two or more.
    last = a[(a["author_position"] == "last") & a["work_id"].isin(multi)]

    # -- lead -----------------------------------------------------------------
    def in_order(size):
        some = a[a["work_id"].isin(n_authors[n_authors == size].index)]
        names = some.assign(s=some["author_name"].map(surname)).groupby("work_id")["s"].agg(list)
        return names.map(lambda s: s == sorted(s))

    ordered = in_order(2)
    alphabetical = float(ordered.mean())
    informative = alphabetical < ALPHABETICAL

    # A field can mix both customs. Journals that list authors by surname are left out of
    # this section, so that a first place always means the same thing.
    every, journals = a, None
    journal_of = works.set_index("work_id")["journal_name"]
    of_two, of_three = (o.groupby(o.index.map(journal_of)).mean() for o in (ordered, in_order(3)))
    by_surname = of_two[(of_two >= ALPHABETICAL) & (of_three.reindex(of_two.index) >= ALPHABETICAL_THREE)].sort_values(ascending=False)
    if informative and len(by_surname):
        kept = set(works[~works["journal_name"].isin(by_surname.index)]["work_id"])
        journals = {
            "total": int(works["journal_name"].nunique()), "left_out": by_surname.index.tolist(),
            "left_out_works": int(len(works) - len(kept)),
            "left_out_alphabetical_share": round(float(ordered[~ordered.index.isin(kept)].mean()), 4),
        }
        a, first, last = (frame[frame["work_id"].isin(kept)] for frame in (a, first, last))
        ordered = ordered[ordered.index.isin(kept)]
        alphabetical = float(ordered.mean())

    def count_by(keys):
        key = keys if isinstance(keys, list) else [keys]
        out = pd.DataFrame({
            "any": a[a["known"]].groupby(key)["work_id"].nunique(),
            "any_multi": a[a["known"] & a["work_id"].isin(multi)].groupby(key)["work_id"].nunique(),
            "first": first[first["known"]].groupby(key)["work_id"].nunique(),
            "last": last[last["known"]].groupby(key)["work_id"].nunique(),
        }).fillna(0).astype(int)
        return out.reset_index()

    by_income = count_by("group")
    by_income["o"] = by_income["group"].map(INCOME_ORDER.index)
    countries = count_by("iso")
    countries["economy"] = countries["iso"].map(inc["Economy"])
    countries["income_group"] = countries["iso"].map(inc["Income group"])

    # The shares above count papers written entirely inside one country or group as "led
    # there", so places that mostly publish on their own score high whoever leads when
    # they work with others. The joint tables keep only papers that cross a border:
    # first and last places held, against the place's average share of the author list.
    def joint(key):
        k = a[a["known"]]
        span = k.groupby("work_id")[key].nunique()
        ids = set(span[span > 1].index)
        k = k[k["work_id"].isin(ids)]
        share = k.groupby(["work_id", key]).size() / k.groupby("work_id").size()
        share = share.reset_index(name="share")
        f = first[first["work_id"].isin(ids) & first["known"]]
        l = last[last["work_id"].isin(ids) & last["known"]]
        share["f_known"] = share["work_id"].isin(set(f["work_id"]))
        share["l_known"] = share["work_id"].isin(set(l["work_id"]))
        out = share.groupby(key).agg(joint=("work_id", "nunique"), author_share=("share", "mean"),
                                     joint_first_known=("f_known", "sum"), joint_last_known=("l_known", "sum"))
        # How far from author_share the position share would stray, 95 times in 100, if each
        # paper drew its first (last) author at random from its own author list.
        share["v"] = share["share"] * (1 - share["share"])
        for pos, flag in (("first", "f_known"), ("last", "l_known")):
            g = share[share[flag]].groupby(key)
            out[f"margin_{pos}"] = (1.96 * g["v"].sum() ** 0.5 / g.size()).round(4)
        out["joint_first"] = f.groupby(key)["work_id"].nunique()
        out["joint_last"] = l.groupby(key)["work_id"].nunique()
        out = out.fillna(0)
        out["author_share"] = out["author_share"].round(4)
        ints = [c for c in out if c.startswith("joint")]
        out[ints] = out[ints].astype(int)
        return out

    joint_income = joint("group").reindex(INCOME_ORDER).dropna().rename_axis("group").reset_index()
    countries = countries.merge(joint("iso").reset_index(), on="iso", how="left").fillna(
        {c: 0 for c in ["joint", "author_share", "margin_first", "margin_last", "joint_first_known", "joint_last_known", "joint_first", "joint_last"]})
    for c in ["joint", "joint_first_known", "joint_last_known", "joint_first", "joint_last"]:
        countries[c] = countries[c].astype(int)

    flags = a.groupby("work_id").agg(hi=("hi", "any"), known=("known", "any"), year=("year", "first"))
    flags["other"] = a.assign(o=a["known"] & ~a["hi"]).groupby("work_id")["o"].any()
    mixed = flags[flags["hi"] & flags["other"]]
    poorer = set(a[a["group"].isin(["Low income", "Lower middle income"])]["work_id"])

    def positions(ids):
        ids = set(ids)
        m = a[a["work_id"].isin(ids) & a["known"]]
        f = first[first["work_id"].isin(ids) & first["known"]]
        l = last[last["work_id"].isin(ids) & last["known"]]
        return {
            "works": len(ids),
            "author_share_high": round(float(m.groupby("work_id")["hi"].mean().mean()), 4),  # averaged paper by paper
            "authors": len(m), "authors_high": int(m["hi"].sum()),
            "first": len(f), "first_high": int(f["hi"].sum()),
            "last": len(l), "last_high": int(l["hi"].sum()),
        }

    lead = {
        "order_informative": informative,
        "two_author_works": int(len(ordered)),
        "two_author_alphabetical_share": round(alphabetical, 4),
        "works": int(a["work_id"].nunique()),
        "works_with_corresponding": int(a[a["is_corresponding"].astype(str).eq("True")]["work_id"].nunique()),
        "by_income": by_income.sort_values("o").drop(columns="o").to_dict("records"),
        "by_income_joint": joint_income.to_dict("records"),
        "by_income_year": count_by(["year", "group"]).to_dict("records"),
        "mixed": positions(mixed.index),
        "mixed_with_low_or_lower_middle": positions(set(mixed.index) & poorer),
        "mixed_by_year": [{"year": int(y), **positions(g.index)} for y, g in mixed.groupby("year")],
        "countries": countries.sort_values("any", ascending=False).to_dict("records"),
        **({"journals": journals} if journals else {}),
    }
    a = every

    # -- place ----------------------------------------------------------------
    iso_of = a.groupby("work_id")["iso"].agg(set)
    first_of = a[a["author_position"] == "first"].groupby("work_id")["iso"].agg(set)
    p = works.assign(place=works["title"].map(places))
    naming = int(p["place"].map(bool).sum())
    p = p.explode("place").dropna(subset=["place"])
    p["income_group"] = p["place"].map(inc["Income group"])
    p["local"] = [c in iso_of[w] for c, w in zip(p["place"], p["work_id"])]
    p["local_first"] = [c in first_of.get(w, set()) for c, w in zip(p["place"], p["work_id"])]
    # No local author found, but some author's country is unknown: cannot be judged, so left out.
    unknown = [(not l) and "" in iso_of[w] for l, w in zip(p["local"], p["work_id"])]
    judged = p[[not u for u in unknown]]

    def tally(frame, key):
        return frame.groupby(key).agg(n=("local", "size"), local=("local", "sum"), local_first=("local_first", "sum")).astype(int).reset_index()

    place_income = tally(judged, "income_group")
    place_income["countries"] = place_income["income_group"].map(judged.groupby("income_group")["place"].nunique())
    place_income["o"] = place_income["income_group"].map(INCOME_ORDER.index)
    place_countries = tally(judged, "place").rename(columns={"place": "iso"})
    place_countries["economy"] = place_countries["iso"].map(inc["Economy"])
    place_countries["income_group"] = place_countries["iso"].map(inc["Income group"])
    place = {
        "works": int(len(works)), "works_naming_a_country": naming,
        "pairs": int(len(judged)), "pairs_unknown": int(sum(unknown)),
        "by_income": place_income.sort_values("o").drop(columns="o").to_dict("records"),
        "countries": place_countries.sort_values("n", ascending=False).to_dict("records"),
    }
    # One column of short country profiles by a single UK author makes up much of the
    # low-income total in palliative care, so the page also states the figure without it.
    series = judged["title"].str.startswith("Politics and palliative care")
    if series.any():
        rest = tally(judged[~series], "income_group")
        rest["o"] = rest["income_group"].map(INCOME_ORDER.index)
        place["series"] = {
            "title": "Politics and palliative care", "pairs": int(series.sum()),
            "by_income_without": rest.sort_values("o").drop(columns="o").to_dict("records"),
        }

    # OpenAlex gives an author the home country of the institution, so staff of a country
    # office count at the head office. The same titles again, with the country authors state.
    b = a[a["work_id"].isin(judged["work_id"])]
    said = b["raw_affiliation"].map(dict((x, stated_country(x)) for x in b["raw_affiliation"].unique())).str.strip("'")
    stated_of = b.assign(said=said.fillna(b["iso"])).groupby("work_id")["said"].agg(set)
    again = judged.assign(local=[c in stated_of[w] for c, w in zip(judged["place"], judged["work_id"])])
    stated = tally(again, "income_group").drop(columns="local_first").set_index("income_group").reindex(INCOME_ORDER).dropna()
    before = place_income.set_index("income_group")
    moved = ((stated["local"] - before["local"]) / before["n"]).abs()[before["n"] >= 100].max()
    print(f"  country as stated by the authors moves a group by up to {100 * moved:.1f} points")
    if moved >= STATED_GAP:
        place["stated"] = {"by_income": stated.astype(int).reset_index().to_dict("records")}

    out = os.path.join(REPO_ROOT, "archive", "five-fields", field, "extra.js")
    with open(out, "w") as f:
        f.write("window.DASHBOARD_EXTRA = " + json.dumps({"lead": lead, "place": place}, separators=(",", ":"), ensure_ascii=False) + ";\n")
    print(field, os.path.getsize(out), "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--field", required=True)
    main(parser.parse_args().field)
