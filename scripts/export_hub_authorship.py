"""
Fold every field's extra.js into archive/five-fields/shared/hub_authorship.js for the hub
page's "who writes about whom" comparison. Recomputes nothing.

    python3 -m scripts.export_hub_authorship
"""
import json
import os

from scripts.export_hub_comparison import DASHBOARD_DIR, FIELD_NAMES, SHARED_DIR

PREFIX = "window.DASHBOARD_EXTRA = "


def main():
    fields = []
    for slug in sorted(os.listdir(DASHBOARD_DIR)):
        path = os.path.join(DASHBOARD_DIR, slug, "extra.js")
        if not os.path.isfile(path):
            continue
        with open(path) as f:
            extra = json.loads(f.read()[len(PREFIX):].rstrip().rstrip(";"))
        fields.append({
            "slug": slug,
            "name": FIELD_NAMES.get(slug, slug),
            "order_informative": extra["lead"]["order_informative"],
            "place_by_income": extra["place"]["by_income"],
            "mixed": extra["lead"]["mixed"],
            **{key: extra["place"][key] for key in ("series", "stated") if key in extra["place"]},
        })
    out = os.path.join(SHARED_DIR, "hub_authorship.js")
    with open(out, "w") as f:
        f.write("window.HUB_AUTHORSHIP = " + json.dumps({"fields": fields}, separators=(",", ":")) + ";\n")
    print(out, [x["slug"] for x in fields])


if __name__ == "__main__":
    main()
