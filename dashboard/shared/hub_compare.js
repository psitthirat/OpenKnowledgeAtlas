// Cross-field comparison on the hub page. Reads window.HUB_COMPARISON
// (scripts/export_hub_comparison.py) and window.HUB_AUTHORSHIP
// (scripts/export_hub_authorship.py), not a single field's data.
(function () {
  "use strict";

  const { INCOME_ORDER, tok, incomeColor, shortIncome, fmtInt, fmtShare, ttTitle, ttRow, bindTip, lines, legend, registerTable } = window.OKA;
  const COMPARISON = window.HUB_COMPARISON;
  const AUTHORSHIP = window.HUB_AUTHORSHIP;
  const fields = (COMPARISON && COMPARISON.fields) || [];

  // One colour per field, defined and checked in style.css as --field-<slug>.
  // A new field needs its own, validated against the others in both themes.
  const fieldColor = (slug) => tok(`--field-${slug}`) || tok("--muted");
  const SHORT = { econ: "Economics", meded: "Health prof. ed.", palli: "Palliative care", devecon: "Dev. economics", hpsr: "Health policy" };
  const shortName = (f) => SHORT[f.slug] || f.name;
  // The narrowest phones have no room for the full end labels.
  const TINY = { econ: "Econ.", meded: "HPE", palli: "Palliative", devecon: "Dev. econ.", hpsr: "Health pol." };
  const fmtPct = (v) => (v * 100).toFixed(0) + "%";
  const fmt3 = (v) => (v === null || v === undefined ? "—" : v.toFixed(3));

  // Collaboration equity: one stacked bar per field, latest year available.
  const SEGS = [
    { key: "high_only_share", label: "High-income only", v: "--bloc-high" },
    { key: "mixed_share", label: "Mixed group", v: "--bloc-mixed" },
    { key: "developing_only_share", label: "Developing-country only", v: "--bloc-dev" },
    { key: "unclassified_share", label: "Income group unknown", v: "--line" },
  ];
  // hub_comparison.js does not say where its last year stops; the field pages do: June 2026.
  const PART_YEARS = { 2026: "January–June 2026" };
  const yearName = (y) => PART_YEARS[y] || y;
  function renderEquity() {
    const host = d3.select("#compare-equity");
    const rows = fields.filter((f) => (f.collaboration_equity_series || []).length).map((f) => ({ f, d: f.collaboration_equity_series[f.collaboration_equity_series.length - 1] }));
    const row = host.selectAll(".equity-row").data(rows).join("div").attr("class", "equity-row");
    row.html(({ f, d }) => `<span>${f.name}, ${yearName(d.year)}</span><div class="equity-bar">${SEGS.filter((s) => d[s.key] > 0).map((s) => `<span style="flex:${d[s.key]} 0 0;background:var(${s.v})"></span>`).join("")}</div>`);
    bindTip(row, ({ f, d }) => ttTitle(`${f.name}, ${yearName(d.year)}`) + SEGS.map((s) => ttRow(s.label, fmtPct(d[s.key] || 0), tok(s.v))).join(""));
    legend("compare-equity-legend", SEGS.map((s) => ({ label: s.label, color: `var(${s.v})` })), "sq");
    registerTable("compare-equity", () => ({ caption: "Share of publications, latest year", head: ["Field", "Year", ...SEGS.map((s) => s.label)], rows: rows.map(({ f, d }) => [f.name, yearName(d.year), ...SEGS.map((s) => fmtPct(d[s.key] || 0))]) }));
  }

  // Small-world coefficient: one line per field, over its full year range.
  function renderSmallWorld() {
    const years = Array.from(new Set(fields.flatMap((f) => f.small_world_series.map((r) => r.year)))).sort((a, b) => a - b);
    const rows = years.map((year) => Object.fromEntries([["year", year], ...fields.map((f) => [f.slug, (f.small_world_series.find((r) => r.year === year) || {}).value])]));
    const last = rows[rows.length - 1];
    lines("chart-compare-smallworld", {
      rows, height: 400, fmt: (d) => d.toFixed(1), tipFmt: (d) => d.toFixed(2), name: "Small-world coefficient over time",
      series: fields.map((f) => ({ key: f.slug, label: f.name, color: fieldColor(f.slug), end: `${last[f.slug].toFixed(1)}  ${shortName(f)}` })),
    });
    registerTable("compare-smallworld", () => ({ caption: "Small-world coefficient of the cumulative network", head: ["Year", ...fields.map((f) => f.name)], rows: rows.map((r) => [r.year, ...fields.map((f) => (r[f.slug] === undefined ? "—" : r[f.slug].toFixed(2)))]) }));
  }

  // Most central countries per field (degree centrality, full network).
  function renderLeaders() {
    document.getElementById("compare-leaders").innerHTML = fields.map((f) => `<div class="leaders-col"><h4>${f.name}</h4><ol class="leaders-list">${f.top_leaders.map((l, i) => `
      <li><span class="rank">${i + 1}.</span><span class="dot" style="background:${incomeColor(l.income_group)}" title="${l.income_group}"></span><span class="name">${l.economy}</span><span class="value">${fmt3(l.degree_centrality)}</span></li>`).join("")}</ol></div>`).join("");
    const groups = INCOME_ORDER.filter((g) => fields.some((f) => f.top_leaders.some((l) => l.income_group === g)));
    legend("compare-leaders-legend", groups.map((g) => ({ label: g, color: incomeColor(g) })), "swatch");
  }

  // Titles that name a country: is an author based there? One line per field
  // across the income groups of the countries named.
  function renderPlace() {
    const data = AUTHORSHIP && AUTHORSHIP.fields;
    const fig = document.getElementById("fig-compare-place");
    if (!data || !data.length) { fig.hidden = true; return; }
    const cell = (f, g) => f.place_by_income.find((r) => r.income_group === g);
    const rows = INCOME_ORDER.map((g) => Object.fromEntries([["group", g], ...data.map((f) => { const c = cell(f, g); return [f.slug, c && c.n ? (100 * c.local) / c.n : null]; })]));
    const last = rows[rows.length - 1];
    lines("chart-compare-place", {
      rows, xKey: "group", yDomain: [0, 100], yExact: true, height: 320, markers: true, fmt: (d) => d.toFixed(1) + "%", axisFmt: (d) => d + "%",
      name: "Titles naming a country with an author based there", xLabels: (g) => shortIncome(g).split(" ").map((w, i) => (i && window.innerWidth < 370 ? "mid." : w)),
      series: data.map((f) => ({ key: f.slug, label: f.name, color: fieldColor(f.slug), end: `${last[f.slug].toFixed(0)}%  ${(window.innerWidth < 350 && TINY[f.slug]) || shortName(f)}` })),
      tip: (r) => ttTitle(`${r.group} countries named`) + data.map((f) => { const c = cell(f, r.group); return ttRow(f.name, `${fmtShare(c.local, c.n)} of ${fmtInt(c.n)}`, fieldColor(f.slug)); }).join(""),
    });
    const s = data.filter((f) => f.series), said = data.filter((f) => f.stated), low = INCOME_ORDER[3];
    document.getElementById("compare-place-note").textContent = "Only a country’s name in the title counts, and high-income studies often leave the country out. Titles naming a low-income country: "
      + data.map((f) => `${fmtInt(cell(f, low).n)} in ${f.name}`).join(", ") + "."
      + s.map((f) => { const w = f.series.by_income_without.find((r) => r.income_group === low); return ` In ${f.name}, a series of short country profiles by one author lowers the figure; without it the low-income share is ${fmtShare(w.local, w.n, 0)}.`; }).join("")
      + (said.length ? ` Some authors work in a country office but are counted at the head office abroad; by the country they state themselves the low-income share is ${said.map((f) => { const w = f.stated.by_income.find((r) => r.income_group === low); return `${fmtShare(w.local, w.n, 0)} in ${f.name}`; }).join(" and ")}.` : "");
    registerTable("compare-place", () => ({
      caption: "Titles that name a country: titles counted, and share with an author based there", head: ["Income group of the country named", ...data.flatMap((f) => [`${f.name}, titles`, `${f.name}, share`])],
      rows: INCOME_ORDER.map((g) => [g, ...data.flatMap((f) => { const c = cell(f, g); return c ? [fmtInt(c.n), fmtShare(c.local, c.n)] : ["—", "—"]; })]),
    }));
  }

  function render() {
    if (fields.length) { renderEquity(); renderSmallWorld(); renderLeaders(); }
    renderPlace();
  }
  if (!fields.length && !AUTHORSHIP) { document.getElementById("panel-compare").hidden = true; return; }
  window.OKA.ready(() => {
    render();
    window.OKA.onTheme(render);
    window.OKA.onResize(render);
  });
})();
