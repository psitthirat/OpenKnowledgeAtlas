// "Who leads, who is written about": the two authorship sections of a field
// page. Reads window.DASHBOARD_EXTRA (extra.js, written by
// scripts/export_extra_metrics.py). Every number on screen is computed here
// from that file; none is typed into the page.
(function () {
  "use strict";

  const X = window.DASHBOARD_EXTRA;
  const section = document.getElementById("section-authorship");
  if (!section) return;
  if (!X || !X.lead || !X.place) {
    section.hidden = true;
    document.querySelectorAll('.toc a[href="#panel-lead"], .toc a[href="#panel-place"]').forEach((a) => a.remove());
    return;
  }
  const { tok, incomeColor, shortIncome, fmtInt, fmtShare, isNarrow, ttTitle, ttRow, bindTip, frame, textWidth, lines, legend, registerTable, lookup, esc } = window.OKA;
  const { lead: L, place: P } = X;
  const MIN_LEAD = 20, MIN_PLACE = 10, SMALL_GROUP = 100;
  const pct = (a, b) => fmtShare(a, b);
  const share = (a, b) => (b ? (100 * a) / b : null);

  // ------------------------------------------------------------------ markup
  const figure = (key, title, body, tag = "h4") => `<figure class="panel fig" data-table="${key}"><figcaption class="fig-head"><${tag}>${title}</${tag}></figcaption>${body}</figure>`;
  const lookupFig = (id, title, note) => `<div class="panel fig fill"><div class="fill-in"><h4>${title}</h4><p class="fig-note">${note}</p><div id="${id}"></div></div></div>`;

  function buildLead() {
    const host = document.getElementById("panel-lead");
    const alpha = pct(L.two_author_alphabetical_share, 1);
    if (!L.order_informative) {
      host.innerHTML = `<div class="sub-head"><h3>Who leads</h3></div>
        <div class="panel fig order-off">
          <div><p class="figure-big">${alpha}</p>
            <p>of the ${fmtInt(L.two_author_works)} papers with two authors list them in alphabetical order. Chance alone would give 50%.</p></div>
          <div class="order-bar" role="img" aria-label="${alpha} in alphabetical order, against 50% expected by chance"><i style="width:${100 * L.two_author_alphabetical_share}%"></i><b></b><span>50%, chance</span></div>
          <div><p>In this field authors are listed by surname, so being first or last on a paper says nothing about who led it.
            The first-author and last-author charts shown for the other fields are left out here for that reason.</p></div>
        </div>`;
      return;
    }
    const m = L.mixed, listed = L.countries.filter((c) => c.any >= MIN_LEAD);
    host.innerHTML = `<div class="sub-head"><h3>Who leads</h3>
        <p>The first author has usually done most of the work and the last author usually heads the group. Order carries that meaning here:
        only ${alpha} of papers with two authors list them alphabetically, about what chance would give (50%).</p></div>
      <div class="grid-7-5">
        <div class="stack">
          ${figure("lead-income", "First and last authors, by income group", `
            <p class="fig-text">Of the papers with at least one author based in the group, the share whose first or last author is also based there.</p>
            <div class="legend top" id="lead-income-legend"></div><svg id="chart-lead-income" class="chart"></svg>
            <p class="fig-note">The last-author share uses papers with two authors or more.</p>`)}
          ${figure("lead-mixed", "Papers that join high-income and other countries", `
            <p class="fig-text">Authors in high-income countries are <strong>${pct(m.authors_high, m.authors)}</strong> of all authors on these
              ${fmtInt(m.works)} papers, <strong>${pct(m.first_high, m.first)}</strong> of first authors and <strong>${pct(m.last_high, m.last)}</strong> of last authors.</p>
            <div class="legend top" id="lead-mixed-legend"></div><svg id="chart-lead-mixed" class="chart"></svg>`)}
          ${figure("lead-year", "High-income share on those papers, by year", `
            <svg id="chart-lead-year" class="chart"></svg><div class="legend" id="lead-year-legend"></div>
            <p class="fig-note" id="lead-year-note"></p>`)}
        </div>
        ${lookupFig("lead-countries", "Look up a country", `First and last authors in the ${fmtInt(listed.length)} countries with ${MIN_LEAD} papers or more. Dot colors show the income group.`)}
      </div>`;
  }

  const named = P.countries.filter((c) => c.n >= MIN_PLACE);
  let withoutSeries = false;
  function buildPlace() {
    const host = document.getElementById("panel-place");
    const s = P.series;
    const small = P.by_income.filter((r) => r.n < SMALL_GROUP).map((r) => r.income_group.toLowerCase());
    host.innerHTML = `<div class="sub-head"><h3>Who is written about</h3>
        <p>${fmtInt(P.works_naming_a_country)} of the ${fmtInt(P.works)} papers name a country in the title. For each country named: is at least one of the authors based there?</p></div>
      <div class="grid-7-5">
        <div class="stack">
          ${figure("place-income", "Titles that name a country, by that country’s income group", `
            ${s ? `<div class="seg" id="place-series" role="group" aria-label="Titles counted">
              <button type="button" data-v="all" aria-pressed="true">All titles</button>
              <button type="button" data-v="rest" aria-pressed="false">Without one series</button></div>` : ""}
            <div class="legend top" id="place-income-legend"></div><svg id="chart-place-income" class="chart"></svg>
            <p class="fig-note" id="place-series-note"></p>`)}
          <div class="reading">
            <h4>How to read this</h4>
            <ul>
              <li>Only a country’s name in the title counts. Studies done in high-income countries often don’t name the country, so the high-income count is low for the amount of work done there.</li>
              <li>A title that names two countries counts once for each.</li>
              <li>Each author counts once, at the first affiliation listed. An author with a second post in the country named is counted elsewhere.</li>
              ${P.pairs_unknown ? `<li>${fmtInt(P.pairs_unknown)} ${P.pairs_unknown === 1 ? "case is" : "cases are"} left out: no author from the country named was found, and the country of at least one author is unknown.</li>` : ""}
              ${small.length ? `<li>The ${small.join(" and ")} group is small (fewer than ${SMALL_GROUP} titles), so a few papers can move its share.</li>` : ""}
              ${L.order_informative ? "" : "<li>Who comes first is not shown, because authors are listed alphabetically in this field.</li>"}
            </ul>
          </div>
        </div>
        ${lookupFig("place-countries", "Look up a country", `The ${fmtInt(named.length)} countries named in ${MIN_PLACE} titles or more. Dot colors show the income group.`)}
      </div>`;
    if (s) {
      host.querySelectorAll("#place-series button").forEach((b) => b.addEventListener("click", () => {
        withoutSeries = b.dataset.v === "rest";
        host.querySelectorAll("#place-series button").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
        drawPlace();
      }));
    }
  }

  // ------------------------------------------------------------------ charts
  function percentAxis(f, x, ticks = [0, 25, 50, 75, 100]) {
    f.g.append("g").selectAll("line").data(ticks).join("line").attr("class", "gridline").attr("x1", x).attr("x2", x).attr("y1", 0).attr("y2", f.innerH);
    f.g.append("g").selectAll("text").data(ticks).join("text").attr("x", x).attr("y", f.innerH + 16)
      .attr("text-anchor", (d, i) => (i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle")).text((d) => d + "%");
  }

  function drawLeadIncome() {
    const c1 = tok("--series-1"), c2 = tok("--series-2");
    const rows = L.by_income.map((r) => ({ ...r, f: share(r.first, r.any), l: share(r.last, r.any_multi) }));
    const step = 54;
    const f = frame("chart-lead-income", { height: rows.length * step + 24, label: "First and last authors by income group", margin: { top: 0, right: 4, bottom: 24, left: 0 } });
    const x = d3.scaleLinear().domain([0, 100]).range([0, f.innerW]);
    percentAxis(f, x);
    const g = f.g.selectAll(".r").data(rows).join("g").attr("transform", (d, i) => `translate(0,${i * step})`);
    const t = g.append("text").attr("y", 15);
    t.append("tspan").attr("class", "t1").style("font-weight", 500).style("font-size", "13px").text((d) => d.group);
    t.append("tspan").attr("dx", 8).text((d) => `${fmtInt(d.any)} papers`);
    g.append("line").attr("x1", 0).attr("x2", f.innerW).attr("y1", 34).attr("y2", 34).attr("class", "baseline").attr("opacity", .5);
    g.append("line").attr("x1", (d) => x(Math.min(d.f, d.l))).attr("x2", (d) => x(Math.max(d.f, d.l))).attr("y1", 34).attr("y2", 34).attr("stroke", tok("--text-2")).attr("stroke-width", 3);
    const dot = (key, color) => g.append("circle").attr("cx", (d) => x(d[key])).attr("cy", 34).attr("r", 7).attr("fill", color).attr("stroke", tok("--surface")).attr("stroke-width", 2);
    dot("l", c2); dot("f", c1);
    const lab = (key, other) => g.append("text").attr("class", "t1 b").attr("y", 34).attr("dy", ".35em")
      .attr("x", (d) => x(d[key]) + (d[key] >= d[other] ? 12 : -12)).attr("text-anchor", (d) => (d[key] >= d[other] ? "start" : "end"))
      .text((d) => d[key].toFixed(1) + "%")
      // Next to the right edge there is no room outside: the higher value moves above its dot.
      .each(function (d) { if (d[key] >= d[other] && x(d[key]) + 12 + this.getComputedTextLength() > f.innerW + 2) d3.select(this).attr("x", f.innerW).attr("text-anchor", "end").attr("y", 15); });
    lab("f", "l");
    g.append("text").attr("class", "t1 b").attr("dy", ".35em").text((d) => d.l.toFixed(1) + "%").attr("y", 34)
      .attr("x", (d) => x(d.l) + (d.l > d.f ? 12 : -12)).attr("text-anchor", (d) => (d.l > d.f ? "start" : "end"))
      .each(function (d) { if (d.l > d.f && x(d.l) + 12 + this.getComputedTextLength() > f.innerW + 2) d3.select(this).attr("x", f.innerW).attr("text-anchor", "end").attr("y", 15); });
    bindTip(g.append("rect").attr("class", "hit").attr("width", f.innerW).attr("height", step), (d) =>
      ttTitle(d.group) + ttRow("Papers with an author there", fmtInt(d.any)) + ttRow("First author based there", pct(d.first, d.any), c1) + ttRow("Last author based there", pct(d.last, d.any_multi), c2));
    legend("lead-income-legend", [{ label: "First author", color: c1 }, { label: "Last author", color: c2 }], "swatch");
    registerTable("lead-income", () => ({
      caption: "Papers with at least one author based in the group", head: ["Income group", "Papers", "First author based there", "Papers with two authors or more", "Last author based there"],
      rows: L.by_income.map((r) => [r.group, fmtInt(r.any), pct(r.first, r.any), fmtInt(r.any_multi), pct(r.last, r.any_multi)]),
    }));
  }

  // A row of touching segments on one 0-100% scale, 2px apart, rounded only at the outer ends.
  function segments(g, x, segs, y, h) {
    const id = "clip" + Math.random().toString(36).slice(2, 8);
    g.append("clipPath").attr("id", id).append("rect").attr("x", 0).attr("y", y).attr("width", x(100)).attr("height", h).attr("rx", 4);
    const b = g.append("g").attr("clip-path", `url(#${id})`);
    let at = 0;
    segs.forEach((s) => {
      const x0 = x(at) + (at > 0 ? 1 : 0), x1 = x(at + s.v) - (at + s.v < 99.99 ? 1 : 0);
      if (x1 > x0) b.append("rect").attr("x", x0).attr("y", y).attr("width", x1 - x0).attr("height", h).attr("fill", s.color);
      at += s.v;
    });
  }

  function drawLeadMixed() {
    const m = L.mixed, hi = tok("--bloc-high"), dev = tok("--bloc-dev");
    const rows = [
      { label: "All authors", n: m.authors, h: m.authors_high }, { label: "First authors", n: m.first, h: m.first_high }, { label: "Last authors", n: m.last, h: m.last_high },
    ];
    const step = 50;
    const f = frame("chart-lead-mixed", { height: rows.length * step + 22, label: "High-income share of authors on mixed papers", margin: { top: 2, right: 0, bottom: 20, left: 0 } });
    const x = d3.scaleLinear().domain([0, 100]).range([0, f.innerW]);
    rows.forEach((r, i) => {
      const g = f.g.append("g").attr("transform", `translate(0,${i * step})`), v = share(r.h, r.n);
      g.append("text").attr("class", "t1").style("font-weight", 500).style("font-size", "13px").attr("y", 13).text(r.label);
      g.append("text").attr("class", "t1 b").attr("y", 13).attr("x", f.innerW).attr("text-anchor", "end").text(v.toFixed(1) + "%");
      segments(g, x, [{ v, color: hi }, { v: 100 - v, color: dev }], 20, 20);
      bindTip(g.append("rect").attr("class", "hit").attr("width", f.innerW).attr("height", step - 4), () =>
        ttTitle(r.label) + ttRow("Based in high-income countries", `${fmtInt(r.h)} (${pct(r.h, r.n)})`, hi) + ttRow("Based in other countries", `${fmtInt(r.n - r.h)} (${pct(r.n - r.h, r.n)})`, dev));
    });
    // Their share of all authors, carried down as the yardstick for the two leading places.
    const ref = x(share(m.authors_high, m.authors));
    f.g.append("line").attr("x1", ref).attr("x2", ref).attr("y1", 16).attr("y2", f.innerH + 2).attr("stroke", tok("--text")).attr("stroke-width", 1.5).attr("stroke-dasharray", "6 4");
    f.g.append("text").attr("class", "t2").attr("x", ref).attr("y", f.innerH + 16).attr("text-anchor", "middle").text(`Their share of all authors, ${pct(m.authors_high, m.authors)}`);
    legend("lead-mixed-legend", [{ label: "Based in high-income countries (% shown)", color: hi }, { label: "Based in other countries", color: dev }], "sq");
    registerTable("lead-mixed", () => ({
      caption: `Authors of the ${fmtInt(m.works)} papers joining high-income and other countries`, head: ["Position", "Authors", "In high-income countries", "Share"],
      rows: rows.map((r) => [r.label, fmtInt(r.n), fmtInt(r.h), pct(r.h, r.n)]),
    }));
  }

  function drawLeadYear() {
    const rows = L.mixed_by_year.map((r) => ({ year: r.year, works: r.works, all: share(r.authors_high, r.authors), first: share(r.first_high, r.first), last: share(r.last_high, r.last) }));
    const S = [{ key: "all", label: "All authors", color: tok("--bloc-mixed") }, { key: "first", label: "First authors", color: tok("--series-1") }, { key: "last", label: "Last authors", color: tok("--series-2") }];
    const vals = rows.flatMap((r) => S.map((s) => r[s.key]));
    const p1 = (v) => v.toFixed(1) + "%";
    lines("chart-lead-year", {
      rows, series: S.map((s) => ({ ...s, end: Math.round(rows[rows.length - 1][s.key]) + "%" })), fmt: p1, axisFmt: (v) => v + "%", height: 200, name: "High-income share by year",
      yDomain: [Math.floor(d3.min(vals) / 10) * 10, Math.ceil(d3.max(vals) / 10) * 10], yExact: true,
      tip: (r) => ttTitle(r.year) + S.map((s) => ttRow(s.label, p1(r[s.key]), s.color)).join("") + ttRow("Papers", fmtInt(r.works)),
    });
    legend("lead-year-legend", S);
    const low = d3.least(rows, (r) => r.works);
    document.getElementById("lead-year-note").textContent = `The axis does not start at zero. Yearly counts run from ${fmtInt(low.works)} papers (${low.year}) to ${fmtInt(d3.max(rows, (r) => r.works))}, so single years move around.`;
    registerTable("lead-year", () => ({ caption: "High-income share of authors on papers joining high-income and other countries", head: ["Year", "Papers", ...S.map((s) => s.label)], rows: rows.map((r) => [r.year, fmtInt(r.works), ...S.map((s) => p1(r[s.key]))]) }));
  }

  function drawPlace() {
    const order = L.order_informative, c1 = tok("--series-1"), soft = tok("--series-1-soft"), track = tok("--track");
    const rows = withoutSeries ? P.series.by_income_without : P.by_income;
    const kinds = order
      ? [{ label: "First author based there", color: c1 }, { label: "Only another author based there", color: soft }, { label: "No author based there", color: track }]
      : [{ label: "At least one author based there", color: c1 }, { label: "No author based there", color: track }];
    const step = 54;
    const f = frame("chart-place-income", { height: rows.length * step + 18, label: "Share of titles with an author based in the country named", margin: { top: 0, right: 0, bottom: 18, left: 0 } });
    const x = d3.scaleLinear().domain([0, 100]).range([0, f.innerW]);
    rows.forEach((r, i) => {
      const g = f.g.append("g").attr("transform", `translate(0,${i * step})`);
      const any = share(r.local, r.n), first = share(r.local_first, r.n);
      const t = g.append("text").attr("y", 14);
      t.append("tspan").attr("class", "t1").style("font-weight", 500).style("font-size", "13px").text(r.income_group);
      t.append("tspan").attr("dx", 8).text(`${fmtInt(r.n)} titles${r.n < SMALL_GROUP ? (isNarrow() ? ", small" : ", a small group") : ""}`);
      g.append("text").attr("class", "t1 b").style("font-size", "13px").attr("y", 14).attr("x", f.innerW).attr("text-anchor", "end").text(any.toFixed(1) + "%");
      segments(g, x, order ? [{ v: first, color: c1 }, { v: any - first, color: soft }, { v: 100 - any, color: track }] : [{ v: any, color: c1 }, { v: 100 - any, color: track }], 21, 20);
      bindTip(g.append("rect").attr("class", "hit").attr("width", f.innerW).attr("height", step - 4), () =>
        ttTitle(r.income_group) + ttRow("Titles naming a country in this group", fmtInt(r.n)) + ttRow("At least one author based there", `${fmtInt(r.local)} (${pct(r.local, r.n)})`)
        + (order ? ttRow("First author based there", `${fmtInt(r.local_first)} (${pct(r.local_first, r.n)})`, c1) : "") + ttRow("No author based there", `${fmtInt(r.n - r.local)} (${pct(r.n - r.local, r.n)})`));
    });
    f.g.append("g").selectAll("text").data([0, 50, 100]).join("text").attr("x", x).attr("y", f.innerH + 12).attr("text-anchor", (d) => ["start", "middle", "end"][d / 50]).text((d) => d + "%");
    legend("place-income-legend", kinds, "sq");
    const note = document.getElementById("place-series-note");
    if (P.series) {
      const g = P.by_income.map((r) => ({ r, w: P.series.by_income_without.find((d) => d.income_group === r.income_group) }));
      const low = g[g.length - 1];
      note.innerHTML = `${fmtInt(P.series.pairs)} of the ${fmtInt(P.pairs)} cases are one series of short country profiles by a single author in the United Kingdom, “${esc(P.series.title)}”.
        Without it, ${pct(low.w.local, low.w.n)} of titles naming a ${low.r.income_group.toLowerCase()} country have an author based there (${pct(low.r.local, low.r.n)} with it).`;
    } else note.textContent = "The figure at the right of each bar is the share with at least one author based in the country named.";
    registerTable("place-income", () => ({
      caption: `Titles that name a country${withoutSeries ? ", without the series" : ""}`,
      head: ["Income group of the country named", "Titles", "At least one author based there", "Share", ...(order ? ["First author based there", "Share"] : [])],
      rows: rows.map((r) => [r.income_group, fmtInt(r.n), fmtInt(r.local), pct(r.local, r.n), ...(order ? [fmtInt(r.local_first), pct(r.local_first, r.n)] : [])]),
    }));
  }

  // ------------------------------------------------------------ country lists
  function buildLookups() {
    if (L.order_informative) {
      lookup("lead-countries", {
        caption: "Countries with 20 papers or more: papers, first authors, last authors", sort: "any", empty: `No match among countries with ${MIN_LEAD} papers or more.`,
        rows: L.countries.filter((c) => c.any >= MIN_LEAD),
        cols: [
          { key: "economy", label: "Country", value: (r) => r.economy },
          { key: "any", label: "Papers", value: (r) => r.any, text: (r) => fmtInt(r.any) },
          { key: "first", label: "First author there", value: (r) => share(r.first, r.any), text: (r) => pct(r.first, r.any) },
          { key: "last", label: "Last author there", value: (r) => (r.any_multi >= MIN_LEAD ? share(r.last, r.any_multi) : null), text: (r) => (r.any_multi >= MIN_LEAD ? pct(r.last, r.any_multi) : "—") },
        ],
      });
    }
    lookup("place-countries", {
      caption: "Countries named in 10 titles or more", sort: "n", empty: `No match among countries named in ${MIN_PLACE} titles or more.`,
      rows: named,
      cols: [
        { key: "economy", label: "Country named", value: (r) => r.economy },
        { key: "n", label: "Titles", value: (r) => r.n, text: (r) => fmtInt(r.n) },
        { key: "local", label: "Any author there", value: (r) => share(r.local, r.n), text: (r) => fmtShare(r.local, r.n, 0) },
        ...(L.order_informative ? [{ key: "first", label: "First author there", value: (r) => share(r.local_first, r.n), text: (r) => fmtShare(r.local_first, r.n, 0) }] : []),
      ],
    });
  }

  function draw() {
    if (L.order_informative) { drawLeadIncome(); drawLeadMixed(); drawLeadYear(); }
    drawPlace();
  }
  buildLead();
  buildPlace();
  window.OKA.ready(() => {
    buildLookups();
    draw();
    window.OKA.onTheme(draw);
    window.OKA.onResize(draw);
  });
})();
