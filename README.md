# OpenKnowledgeAtlas

**Who decides what counts as knowledge? 250 subjects, 240 countries and territories**

The site counts 61.8 million research articles in OpenAlex (2015 to 2025) and shows, for every subject and
country: whose work each journal list keeps, who writes about whom, which countries write together, and
how many articles have no country on record. All of it comes from count queries; no article records are downloaded.

It grew out of a study of one field, *"Decolonizing Health Professions Education Research: An
Analysis of Global Network Patterns and Equity Implications"*, and four more like it, which apply **Social
Network Analysis (SNA)** to detailed records from leading journals. Those five studies left the site in December
2026. Their pages, data and code are kept in [`archive/five-fields/`](archive/five-fields/), `fields/` and `scripts/`.

---

## Background
Colonial legacies persist in academic research, dominated by high-income countries (HICs).
Traditional bibliometrics fail to capture power relations. SNA offers structural insights into
inequities, identifying central actors, peripheral regions, and emerging knowledge brokers —
a lens that applies as much to economics or clinical science as it does to health professions
education.

---

## The site
- **https://psitthirat.github.io/OpenKnowledgeAtlas/** in English
- **https://psitthirat.github.io/OpenKnowledgeAtlas/th/** in Thai

Old addresses (`/world/`, `/meded/`, `/econ/`, `/palli/`, `/devecon/`, `/hpsr/`) forward to the home page.
It is a static D3.js page that reads precomputed counts, so it needs no server or API calls. Any push to `dashboard/` on
`main` redeploys it automatically via GitHub Actions (`.github/workflows/pages.yml`).

**To refresh the numbers** (an OpenAlex key in `.env`; the counts take two or three days of the free daily allowance):
```bash
python3 scripts/fetch_world.py          # articles by subject, country, language and journal list
python3 scripts/fetch_world_years.py    # articles per year and language
python3 scripts/fetch_world_who.py      # who writes about whom, and which countries write together
python3 scripts/fetch_world_leads.py    # downloads a random sample of records (about 230,000 articles, 2 GB before compression)
python3 scripts/count_world_leads.py    # where first and last authors of joint articles work -> data/world/leads.csv
python3 scripts/export_world.py         # writes dashboard/world/data/
```

---

## Repository Structure
```
data/
  source_id.csv        # Field registry: which journals/sources belong to which field (the `group` column)
  world-map/            # Reference data shared by every field: country boundaries, languages, income groups
  metadata/               # Per-field cleaned works/authorships (gitignored — regenerate via each field's pipeline notebook)
    meded/, econ/, ...

output/
  scraped/              # Per-field raw OpenAlex scrape output (gitignored — regenerate locally)
    meded/, econ/, ...
  map/                  # Global institution/affiliation/author -> country-code crosswalks (shared across every field, see below)
    pending/             # Scratch exports from scripts/geocode_workflow.py, consumed by merge_labels()

fields/
  meded/pipeline.ipynb   # Scrape -> clean -> geocode -> SNA for Health Professions Education
  econ/pipeline.ipynb    # Same pipeline, parameterized for Economics & Business
  palli/pipeline.ipynb   # Same pipeline, parameterized for Hospice & Palliative Care
  devecon/pipeline.ipynb # Same pipeline, parameterized for Development Economics
  hpsr/pipeline.ipynb    # Same pipeline, parameterized for Health Policy & Systems

scripts/
  scrp_article.py         # Scrapes works/authorships from the OpenAlex API
  fetch_field.py            # Command-line fetch (resumable, keeps full records) and clean for one field
  match_check.py            # Corrects the country where OpenAlex matched the wrong institution
  affiliation_country.py    # Reads the country an affiliation states (country offices, unmatched strings)
  geocode_workflow.py       # Fills institution_country_code from the shared crosswalk; export/merge loop for new institutions (see below)
  process.py                 # Affiliation-string parsing utilities
  geocoder.py                  # NLP + Google Maps geocoding (legacy fallback, not used by the current pipeline — see legacy/README.md)
  network.py                     # Co-authorship graph construction, centrality, community detection
  visualization.py                # Choropleth/bump-chart/network plotting helpers (used inside each field's notebook)
  export_dashboard_data.py         # Exports one field's aggregations to archive/five-fields/<field>/data.js + shared/world.js
  export_hub_comparison.py         # Re-aggregates every field's data.js into archive/five-fields/shared/hub_comparison.js for the comparison page
  title_places.py                  # Finds country names in paper titles (used by export_extra_metrics.py)
  export_extra_metrics.py          # "Who leads" and "who is written about" for every field -> archive/five-fields/<field>/extra.js
  fetch_world.py, fetch_world_years.py   # Count queries only (no records) for the all-subjects map -> data/world/
  fetch_world_who.py               # Count queries only: titles that name a country, articles across borders, ties between countries
  fetch_world_leads.py, count_world_leads.py   # First and last authors of joint articles, from a random sample; the sample itself stays local
  export_world.py                  # Turns those counts into dashboard/world/data/
  export_hub_authorship.py         # Folds every field's extra.js into archive/five-fields/shared/hub_authorship.js

dashboard/
  index.html, th/index.html  # Home page: the all-subjects map, English and Thai
  shared/                # style.css, ui.js, tooltip.js, share.js, fonts/, vendor/
  world/                 # What the map runs on: text.js (all sentences), world.js, world.css, data/. Its index pages only forward old links
  meded/, econ/, palli/, devecon/, hpsr/   # Forward old links to the home page

archive/five-fields/   # The five studies of leading journals as they were on the site, and their comparison page (fields/)

legacy/                # Pre-OpenAlex, Scopus-era pipeline and the original Thailand subanalysis -- kept for reference, not maintained (see legacy/README.md)
```

---

## What's global vs. per-field, and why
- **Per-field** (namespaced under a field slug like `meded` or `econ`): scraped/cleaned data,
  the pipeline notebook, the dashboard page and its `data.js`. These are specific to one field's
  journals and can't be shared.
- **Global** (flat, no field namespace, intentionally): `data/world-map/` (country boundaries,
  income groups), `data/source_id.csv` (the field registry itself), and the three crosswalks in
  `output/map/` (`geocode_ins.csv`, `geocode_aff.csv`, `geocode_author.csv`). An institution
  doesn't change country because a new field started scraping — a code learned once for
  "Harvard University" should never need re-labeling for the next field. Keeping these global is
  what makes adding a field cheap after the first one or two.

---

## The geocoding workflow
Bibliometric records don't always carry a clean institution country code. The pipeline resolves
`institution_country_code` in four stages, run automatically by
`geocode_workflow.impute_country_codes()` inside each field's pipeline notebook:
1. Look up `institution_id` in the shared `output/map/geocode_ins.csv` crosswalk.
2. Fall back to `raw_affiliation` text in `output/map/geocode_aff.csv`.
3. Fall back to `author_id` in `output/map/geocode_author.csv` (per-author manual override).
4. Iteratively infer from the same author's other works (nearest publication year) and
   co-authors on the same work (majority country).

**Wrong matches.** OpenAlex sometimes matches an affiliation to the wrong institution: "MIT" to the
Moscow Institute of Thermal Technology, or CEPR, the European economists' network, to a think tank in
Washington. `python3 -m scripts.match_check --field <field>` finds the records whose own affiliation
text rules out the matched institution, and writes the corrected countries to
`data/metadata/<field>/match_fixes.csv`. The two export scripts apply that file; `authorships.csv`
itself is never changed. Known mix-ups are listed in `data/wrong_matches.csv`. A record is left alone
when its text also names the institution's own country, or when the institution has offices abroad.

Whatever's still missing after that is a genuinely new institution/affiliation the crosswalk
hasn't seen before. Rather than hand-exporting a CSV, labeling it in a separate chat, and
hand-merging it back in (which is how this repo used to do it, and how it drifted — see
`legacy/README.md`), the loop is now:

```bash
python3 -m scripts.geocode_workflow export --field econ --kind institution
python3 -m scripts.geocode_workflow export --field econ --kind affiliation
# Fill in the institution_country_code column of the printed pending file --
# e.g. by asking Claude Code to label it, in a session against this repo,
# the same way this tooling itself was built and exercised.
python3 -m scripts.geocode_workflow merge --kind institution \
    --pending output/map/pending/geocode_institution_econ.csv
python3 -m scripts.geocode_workflow merge --kind affiliation \
    --pending output/map/pending/geocode_affiliation_econ.csv
# Re-run the pipeline notebook's geocoding cell to pick up the newly-labeled rows.
```

`export_pending` only ever returns institutions/affiliations *not already* in the crosswalk, so
re-running it doesn't regenerate a bloated list of things you've already labeled.

---

## Adding a new field to the archived studies
The site itself needs none of this: it already holds every subject.

1. Add the field's journal/source IDs to `data/source_id.csv` under a new `group` value.
2. `python3 -m scripts.fetch_field fetch --field <field>`, then
   `python3 -m scripts.fetch_field pending --field <field>` to list the institutions and affiliation
   strings whose country cannot be read. Strings that state a country are left out, because the next
   step reads them itself (`read_country` in `scripts/fetch_field.py`). Label what is left, and merge it
   (see the loop above) **before** the next step, so that a stated affiliation is always used ahead of
   the inference from co-authors.
3. `python3 -m scripts.fetch_field clean --field <field>` writes `data/metadata/<field>/`. Copy
   `fields/devecon/pipeline.ipynb` to `fields/<field>/pipeline.ipynb` and change `group` for the
   exploratory figures.
4. Run `python3 -m scripts.export_dashboard_data --field <field>` and
   `python3 -m scripts.export_extra_metrics --field <field>` to generate `data.js` and `extra.js`
   in `archive/five-fields/<field>/`.
5. Copy `archive/five-fields/devecon/index.html` to `archive/five-fields/<field>/`, edit the hero copy and meta tags in
   `index.html` (paths already point at `../shared/`, no need to touch those).
6. Add a card for the new field on `archive/five-fields/fields/index.html` (the comparison page), a link in every page's field
   menu, and a `FIELD_NAMES` entry in `scripts/export_hub_comparison.py`.
7. Run `python3 -m scripts.export_hub_comparison` and `python3 -m scripts.export_hub_authorship`
   to fold the new field into the hub
   page's cross-field comparison (collaboration equity, small-world coefficient, most
   central countries). A new field also needs its own colour,
   `--field-<slug>` in `archive/five-fields/shared/style.css` (light and dark, checked against the other field colours
   for colour-blind readers), and short names in `archive/five-fields/shared/hub_compare.js`.

---

## Methods
- **The site**: counts from the OpenAlex API, articles of 2015 to 2025, in OpenAlex's 250 subfields that hold articles. The page explains
  each count under "How this was counted".
- **The archived studies**: field-specific journals indexed via the OpenAlex API (2015–2026). Each field's
  journal list is authored once in `data/source_id.csv`, with its selection basis noted in that
  field's pipeline notebook -- the Hospice & Palliative Care list, for instance, is the top 20
  publications under Google Scholar Metrics' *Hospice & Palliative Medicine* subcategory, ranked
  by h5-index. Development Economics and Health Policy & Systems use the same rule, with the
  *Development Economics* and *Health Policy & Medical Law* subcategories.
- **Unit**: Country-level co-authorship.
- **Analysis**: Bibliometrics, SNA (density, modularity, centrality), visualizations with NetworkX and D3.js.

---

## Key Findings — Health Professions Education
- HICs dominate the network core; LICs remain peripheral.
- South–South collaboration is minimal.
- Some LMICs (e.g., Kenya, Cambodia, Sudan) show emerging centrality.
- The field is in a transitional phase of decolonization.

---

## Usage
```bash
git clone https://github.com/psitthirat/OpenKnowledgeAtlas.git
cd OpenKnowledgeAtlas
pip install -r scripts/requirements.txt
```
Then open a field's notebook (e.g. `fields/meded/pipeline.ipynb`) to reproduce that field's
analysis, or run the pipeline scripts directly for a given field:
```bash
python3 -m scripts.export_dashboard_data --field meded   # regenerate archive/five-fields/meded/data.js
python3 -m scripts.export_hub_comparison                 # always run after it, or the hub page shows old numbers
```

---

## Citation
**Health Professions Education study**: Sitthirat P, Yoadsanit S, Limchantra P, et al. Moving Towards
Decolonizing Health Professions Education Research: An Analysis of Global Network Patterns and Equity
Implications. *Scientometrics*. 2026. [doi:10.1007/s11192-026-05860-2](https://doi.org/10.1007/s11192-026-05860-2)

---

## Equitable Partnership
This project was conceived, conducted, and written by a Thailand-based LMIC team with shared leadership, fair attribution, and inclusive dissemination.

---

## License
Released under the **MIT License**.
