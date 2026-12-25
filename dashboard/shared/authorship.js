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
  const { tok, incomeColor, shortIncome, fmtInt, fmtShare, isNarrow, ttTitle, ttRow, bindTip, frame, textWidth, lines, legend, registerTable, lookup, esc, partYear, INCOME_ORDER, leadGap, gapText, nPoints } = window.OKA;
  const { lead: L, place: P } = X;
  // Some fields mix journals that list authors by surname with journals that don't (L.journals).
  // The first are left out of "Who leads". The titles section keeps the first-author split only
  // where those journals are a small part of the field.
  const J = L.journals || null, one = J && J.left_out.length === 1;
  const showFirst = L.order_informative && (!J || J.left_out_works / P.works < 0.1);
  const MIN_JOINT = 20, MIN_PLACE = 10, SMALL_GROUP = 100;
  const pct = (a, b) => fmtShare(a, b);
  const p1 = (v) => v.toFixed(1) + "%";
  const share = (a, b) => (b ? (100 * a) / b : null);

  // ------------------------------------------------------------------ markup
  const figure = (key, title, body, tag = "h4") => `<figure class="panel fig" data-table="${key}"><figcaption class="fig-head"><${tag}>${title}</${tag}></figcaption>${body}</figure>`;
  const incomeKey = `<div class="legend income-key">${INCOME_ORDER.map((g) => `<span class="legend-item"><i class="swatch" style="background:var(${window.OKA.INCOME_VAR[g]})"></i>${shortIncome(g)}</span>`).join("")}</div>`;
  const lookupFig = (id, title, note) => `<div class="panel fig fill"><div class="fill-in"><h4>${title}</h4><p class="fig-note">${note}</p>${incomeKey}<div id="${id}"></div></div></div>`;

  // Which gaps in the income chart chance alone could give, said from the data.
  function incomeGaps() {
    const all = L.by_income_joint.flatMap((r) => ["first", "last"].map((key) => ({ r, key, g: leadGap(r, key) })));
    const within = all.filter((d) => !d.g.clear);
    const size = (v) => nPoints(v, 1).replace("point", "percentage point");
    if (within.length > all.length / 2) {
      const clear = all.filter((d) => d.g.clear).map(({ r, key, g }) => `${key} authors in ${r.group.toLowerCase().replace(/ /g, "-")} countries (${gapText(g)})`);
      return clear.length ? `Only ${clear.length === 1 ? "one gap is" : `${clear.length} gaps are`} larger than chance alone would usually give: ${clear.join("; ")}. The rest are not clear differences.` : "No gap here is larger than chance alone would usually give.";
    }
    return within.map(({ r, key, g }) => `${r.group}, ${key} authors: the gap of ${size(g.points)} is within the ${nPoints(g.margin, 1)} that chance alone could give, so it is not a clear difference.`).join(" ")
      + (within.length ? " The other gaps are" : "Every gap here is") + " larger than chance alone would usually give.";
  }

  function buildLead() {
    const host = document.getElementById("panel-lead");
    const alpha = pct(L.two_author_alphabetical_share, 1);
    if (!L.order_informative) {
      host.innerHTML = `<div class="sub-head"><h3>Who leads</h3></div>
        <div class="panel fig order-off">
          <div><p class="figure-big">${alpha}</p>
            <p>of the ${fmtInt(L.two_author_works)} papers with two authors list them in alphabetical order. Chance alone would give 50%.</p></div>
          <div class="order-bar" role="img" aria-label="${alpha} in alphabetical order, against 50% expected by chance"><i style="width:${100 * L.two_author_alphabetical_share}%"></i><b></b><span>50%, chance</span></div>
          <div><p>In this field authors are usually listed by surname, so being first or last on a paper says little about who led it.
            The first-author and last-author charts shown for the other fields are left out here for that reason.</p></div>
        </div>`;
      return;
    }
    const m = L.mixed, listed = L.countries.filter((c) => c.joint >= MIN_JOINT);
    host.innerHTML = `<div class="sub-head"><h3>Who leads</h3>
        ${J ? `<p>The first author has usually done most of the work and the last author usually heads the group, unless a journal lists authors by surname.
        In ${one ? "one" : J.left_out.length} of this field’s ${J.total} journals that is common: ${pct(J.left_out_alphabetical_share, 1)} of ${one ? "its" : "their"} papers with two authors are in alphabetical order, against 50% by chance.
        ${one ? `That journal, the ${esc(J.left_out[0])}, is left out of this section and of the “Who leads” map.` : `They are left out of this section and of the “Who leads” map: ${J.left_out.map(esc).join(", ")}.`} In the other ${J.total - J.left_out.length} journals the share is ${alpha}, nearer to chance.</p>`
        : `<p>The first author has usually done most of the work and the last author usually heads the group. Order carries that meaning here:
        only ${alpha} of papers with two authors list them alphabetically, about what chance would give (50%).</p>`}
        <p>Only papers written across countries and territories, or across income groups, are counted. A paper written inside one country is always led from there,
        so it cannot show who leads when countries work together. If position followed the author list, a place would have the same share of first
        and last authors as of all authors.</p></div>
      <div class="grid-7-5">
        <div class="stack">
          ${figure("lead-mixed", "Papers that join high-income and other countries", `
            <p class="fig-text">On these ${fmtInt(m.works)} papers, authors in high-income countries are on average <strong>${pct(m.author_share_high, 1)}</strong> of the author list,
              but <strong>${pct(m.first_high, m.first)}</strong> of first authors and <strong>${pct(m.last_high, m.last)}</strong> of last authors.</p>
            <div class="legend top" id="lead-mixed-legend"></div><svg id="chart-lead-mixed" class="chart"></svg>`)}
          ${figure("lead-income", "First and last authors, by income group", `
            <p class="fig-text">Papers whose authors span two or more income groups. For each group on a paper: its average share of the author list,
              and how often the first or last author is based there.</p>
            <div class="legend top" id="lead-income-legend"></div><svg id="chart-lead-income" class="chart"></svg>
            <p class="fig-note">A paper counts once in every group on it, so the groups can’t be added up. ${incomeGaps()} The axis does not start at zero.</p>`)}
          ${figure("lead-year", "High-income share by year, on papers that join high-income and other countries", `
            <svg id="chart-lead-year" class="chart"></svg><div class="legend" id="lead-year-legend"></div>
            <p class="fig-note" id="lead-year-note"></p>`)}
        </div>
        ${lookupFig("lead-countries", "Look up a country", `Papers written with at least one other country, in the ${fmtInt(listed.length)} countries with ${MIN_JOINT} or more of them. Share of authors is the country’s average share of the author list on those papers. <span class="up">▲</span> or <span class="down">▼</span> marks clearly more or fewer than that share: a gap larger than chance alone would usually give on those papers.`)}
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
              ${P.stated ? "<li>An author at an international organization counts at its head office, because that is how OpenAlex records it: staff of the World Bank in Kampala count as based in the United States. The note under the chart gives the shares with the country the authors state themselves.</li>" : ""}
              ${L.order_informative ? "" : "<li>Who comes first is not shown, because authors are usually listed alphabetically in this field.</li>"}
              ${J ? `<li>All ${J.total} journals are counted${showFirst ? `, with the ${J.left_out.map(esc).join(", ")}, where a first place can reflect a surname (${pct(J.left_out_works, P.works)} of papers).` : `. Who comes first is not shown, because ${J.left_out.length} of them often list authors alphabetically.`}</li>` : ""}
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

  // Per income group: its share of the author list (a neutral tick), of first authors and of last authors.
  function drawLeadIncome() {
    const c0 = tok("--text-2"), c1 = tok("--series-1"), c2 = tok("--series-2"), surface = tok("--surface");
    const rows = L.by_income_joint.map((r) => ({ ...r, a: 100 * r.author_share, f: share(r.joint_first, r.joint_first_known), l: share(r.joint_last, r.joint_last_known) }));
    const vals = rows.flatMap((r) => [r.a, r.f, r.l]);
    const x0 = Math.floor((d3.min(vals) - 1) / 10) * 10, x1 = Math.ceil((d3.max(vals) + 1) / 10) * 10;
    const step = 58, head = 18, narrow = isNarrow();
    const f = frame("chart-lead-income", { height: head + rows.length * step + 24, label: "Share of all, first and last authors by income group", margin: { top: head, right: 0, bottom: 24, left: 0 } });
    const x = d3.scaleLinear().domain([x0, x1]).range([0, f.innerW]);
    percentAxis(f, x, d3.range(x0, x1 + 1, 10));
    const colW = narrow ? 52 : 64;
    const cols = [{ key: "a", label: "Authors" }, { key: "f", label: "First" }, { key: "l", label: "Last" }].map((c, i) => ({ ...c, x: f.innerW - (2 - i) * colW }));
    // The figures stand in columns under their own headings, so none has to be matched by colour alone.
    const plate = f.g.append("g");
    plate.append("rect").attr("x", f.innerW - 3 * colW).attr("y", -head).attr("width", 3 * colW).attr("height", head).attr("fill", surface);
    plate.selectAll("text").data(cols).join("text").attr("class", "t2").attr("x", (c) => c.x).attr("y", -6).attr("text-anchor", "end").text((c) => c.label);
    const g = f.g.selectAll(".r").data(rows).join("g").attr("transform", (d, i) => `translate(0,${i * step})`);
    g.append("rect").attr("width", f.innerW).attr("height", 24).attr("fill", surface);
    const t = g.append("text").attr("y", 16);
    t.append("tspan").attr("class", "t1").style("font-weight", 500).style("font-size", "13px").text((d) => (f.innerW < 290 ? shortIncome(d.group) : d.group));
    if (!narrow) t.append("tspan").attr("dx", 8).text((d) => `${fmtInt(d.joint)} papers`);
    cols.forEach((c) => g.append("text").attr("class", "t1 b").attr("x", c.x).attr("y", 16).attr("text-anchor", "end").text((d) => d[c.key].toFixed(1) + "%"));
    const my = 39;
    g.append("line").attr("x1", 0).attr("x2", f.innerW).attr("y1", my).attr("y2", my).attr("class", "baseline").attr("opacity", .5);
    g.append("line").attr("x1", (d) => x(Math.min(d.a, d.f, d.l))).attr("x2", (d) => x(Math.max(d.a, d.f, d.l))).attr("y1", my).attr("y2", my).attr("stroke", tok("--muted")).attr("stroke-width", 2);
    g.append("line").attr("x1", (d) => x(d.a)).attr("x2", (d) => x(d.a)).attr("y1", my - 11).attr("y2", my + 11).attr("stroke", c0).attr("stroke-width", 3);
    // Two marks on nearly the same value step apart up and down, so neither hides the other.
    const apart = (d) => (Math.abs(x(d.f) - x(d.l)) < 10 ? 6 : 0);
    g.append("rect").attr("x", -5.5).attr("y", -5.5).attr("width", 11).attr("height", 11).attr("rx", 1.5).attr("transform", (d) => `translate(${x(d.l)},${my + apart(d)}) rotate(45)`).attr("fill", c2).attr("stroke", surface).attr("stroke-width", 1.5);
    g.append("circle").attr("cx", (d) => x(d.f)).attr("cy", (d) => my - apart(d)).attr("r", 6.5).attr("fill", c1).attr("stroke", surface).attr("stroke-width", 1.5);
    bindTip(g.append("rect").attr("class", "hit").attr("width", f.innerW).attr("height", step), (d) =>
      ttTitle(d.group) + ttRow("Papers across income groups", fmtInt(d.joint)) + ttRow("Average share of the author list", pct(d.author_share, 1), c0)
      + ttRow("First author based there", pct(d.joint_first, d.joint_first_known), c1) + ttRow("Last author based there", pct(d.joint_last, d.joint_last_known), c2));
    legend("lead-income-legend", [{ label: "Average share of the author list", color: c0, kind: "tick" }, { label: "First author", color: c1, kind: "swatch" }, { label: "Last author", color: c2, kind: "dia" }]);
    registerTable("lead-income", () => ({
      caption: "Papers whose authors span two or more income groups", head: ["Income group", "Joint papers", "Share of authors", "First", "Last"],
      rows: L.by_income_joint.map((r) => [r.group, fmtInt(r.joint), pct(r.author_share, 1), pct(r.joint_first, r.joint_first_known), pct(r.joint_last, r.joint_last_known)]),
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
      // The baseline is averaged paper by paper, so a paper with a very long author list counts once, like any other.
      { label: "Average share of the author list", papers: m.works, v: 100 * m.author_share_high },
      { label: "First authors", papers: m.first, h: m.first_high, v: share(m.first_high, m.first) }, { label: "Last authors", papers: m.last, h: m.last_high, v: share(m.last_high, m.last) },
    ];
    const step = 50;
    const f = frame("chart-lead-mixed", { height: rows.length * step + 22, label: "High-income share of authors on mixed papers", margin: { top: 2, right: 0, bottom: 20, left: 0 } });
    const x = d3.scaleLinear().domain([0, 100]).range([0, f.innerW]);
    rows.forEach((r, i) => {
      const g = f.g.append("g").attr("transform", `translate(0,${i * step})`), { v } = r;
      const cell = (n, p) => (r.h === undefined ? p1(p) : `${fmtInt(n)} (${p1(p)})`);
      g.append("text").attr("class", "t1").style("font-weight", 500).style("font-size", "13px").attr("y", 13).text(r.label);
      g.append("text").attr("class", "t1 b").attr("y", 13).attr("x", f.innerW).attr("text-anchor", "end").text(v.toFixed(1) + "%");
      segments(g, x, [{ v, color: hi }, { v: 100 - v, color: dev }], 20, 20);
      bindTip(g.append("rect").attr("class", "hit").attr("width", f.innerW).attr("height", step - 4), () =>
        ttTitle(r.label) + ttRow("Based in high-income countries", cell(r.h, v), hi) + ttRow("Based in other countries", cell(r.papers - r.h, 100 - v), dev) + ttRow("Papers", fmtInt(r.papers)));
    });
    // Their share of the author list, carried down as the yardstick for the two leading places.
    const ref = x(rows[0].v);
    f.g.append("line").attr("x1", ref).attr("x2", ref).attr("y1", 16).attr("y2", f.innerH + 2).attr("stroke", tok("--text")).attr("stroke-width", 1.5).attr("stroke-dasharray", "6 4");
    f.g.append("text").attr("class", "t2").attr("x", ref).attr("y", f.innerH + 16).attr("text-anchor", "middle").text(`Their share of the author list, ${p1(rows[0].v)}`);
    legend("lead-mixed-legend", [{ label: "Based in high-income countries (% shown)", color: hi }, { label: "Based in other countries", color: dev }], "sq");
    registerTable("lead-mixed", () => ({
      caption: `Authors of the ${fmtInt(m.works)} papers joining high-income and other countries`, head: ["Position", "Papers", "Based in high-income countries", "Share"],
      rows: rows.map((r) => [r.label, fmtInt(r.papers), r.h === undefined ? "—" : fmtInt(r.h), p1(r.v)]),
    }));
  }

  function drawLeadYear() {
    const rows = L.mixed_by_year.map((r) => ({ year: r.year, works: r.works, all: 100 * r.author_share_high, first: share(r.first_high, r.first), last: share(r.last_high, r.last) }));
    const S = [{ key: "all", label: "Average share of the author list", color: tok("--bloc-mixed") }, { key: "first", label: "First authors", color: tok("--series-1") }, { key: "last", label: "Last authors", color: tok("--series-2") }];
    const vals = rows.flatMap((r) => S.map((s) => r[s.key]));
    const part = partYear(DASHBOARD_DATA.summary.date_max);
    lines("chart-lead-year", {
      rows, series: S.map((s) => ({ ...s, end: Math.round(rows[rows.length - 1][s.key]) + "%" })), fmt: p1, axisFmt: (v) => v + "%", height: 200, name: "High-income share by year",
      dashedFrom: part.year ? part.year - 1 : undefined,
      yDomain: [Math.floor(d3.min(vals) / 10) * 10, Math.ceil(d3.max(vals) / 10) * 10], yExact: true,
      tip: (r) => ttTitle(r.year === part.year ? part.name : r.year) + S.map((s) => ttRow(s.label, p1(r[s.key]), s.color)).join("") + ttRow("Papers", fmtInt(r.works)),
    });
    legend("lead-year-legend", S);
    const low = d3.least(rows, (r) => r.works);
    document.getElementById("lead-year-note").textContent = `The axis does not start at zero. Yearly counts run from ${fmtInt(low.works)} papers (${low.year}) to ${fmtInt(d3.max(rows, (r) => r.works))}, so single years move around. ${part.note("Dashed line:")}`;
    registerTable("lead-year", () => ({ caption: "High-income share of authors on papers joining high-income and other countries", head: ["Year", "Papers", ...S.map((s) => s.label)], rows: rows.map((r) => [r.year === part.year ? part.name : r.year, fmtInt(r.works), ...S.map((s) => p1(r[s.key]))]) }));
  }

  function drawPlace() {
    const order = showFirst, c1 = tok("--series-1"), soft = tok("--series-1-soft"), track = tok("--track");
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
    } else if (P.stated) {
      const was = (g) => P.by_income.find((d) => d.income_group === g), last = P.stated.by_income.length - 1;
      note.textContent = "Counting the country the authors state in their affiliation, instead of the head office of their institution, the shares are "
        + P.stated.by_income.map((d, i) => `${i === last ? "and " : ""}${pct(d.local, d.n)} for ${d.income_group.toLowerCase().replace(/ /g, "-")} countries${i === last ? ` (${pct(was(d.income_group).local, d.n)} in the chart)` : ""}`).join(", ") + ".";
    } else note.textContent = "The figure at the right of each bar is the share with at least one author based in the country named.";
    registerTable("place-income", () => ({
      caption: `Titles that name a country${withoutSeries ? ", without the series" : ""}`,
      head: ["Income group of the country named", "Titles", "At least one author based there", "Share", ...(order ? ["First author based there", "Share"] : [])],
      rows: rows.map((r) => [r.income_group, fmtInt(r.n), fmtInt(r.local), pct(r.local, r.n), ...(order ? [fmtInt(r.local_first), pct(r.local_first, r.n)] : [])]),
    }));
  }

  // ------------------------------------------------------------ country lists
  // A mark only where the gap to the share of authors is clear, the same rule as on the map.
  const withMark = (r, key) => {
    const g = leadGap(r, key), v = pct(r[`joint_${key}`], r[`joint_${key}_known`]);
    if (!g.clear) return `<span class="mark"></span>${v}`;
    const up = g.points > 0;
    return `<span class="mark ${up ? "up" : "down"}" title="${gapText(g)} than its share of authors"><span aria-hidden="true">${up ? "▲" : "▼"}</span></span>${v}<span class="vh">, ${gapText(g)} than its share of authors</span>`;
  };
  function buildLookups() {
    if (L.order_informative) {
      lookup("lead-countries", {
        caption: `Countries with ${MIN_JOINT} joint papers or more: joint papers, share of authors, first authors, last authors`, sort: "joint", empty: `No match among countries with ${MIN_JOINT} joint papers or more.`,
        rows: L.countries.filter((c) => c.joint >= MIN_JOINT),
        cols: [
          { key: "economy", label: "Country", value: (r) => r.economy },
          { key: "joint", label: "Joint papers", value: (r) => r.joint, text: (r) => fmtInt(r.joint) },
          { key: "author_share", label: "Share of authors", value: (r) => r.author_share, text: (r) => pct(r.author_share, 1) },
          { key: "first", label: "First", value: (r) => share(r.joint_first, r.joint_first_known), text: (r) => withMark(r, "first") },
          { key: "last", label: "Last", value: (r) => share(r.joint_last, r.joint_last_known), text: (r) => withMark(r, "last") },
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
        ...(showFirst ? [{ key: "first", label: "First author there", value: (r) => share(r.local_first, r.n), text: (r) => fmtShare(r.local_first, r.n, 0) }] : []),
      ],
    });
  }

  function draw() {
    if (L.order_informative) { drawLeadMixed(); drawLeadIncome(); drawLeadYear(); }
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
