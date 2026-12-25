(function () {
  "use strict";

  const DATA = window.DASHBOARD_DATA;
  const WORLD = window.WORLD_GEOJSON;
  const LEAD = (window.DASHBOARD_EXTRA || {}).lead || null;
  const {
    INCOME_ORDER, tok, incomeColor, shortIncome, isNum, fmtInt, fmtCompact, fmtDec, fmtShare, isNarrow,
    ttTitle, ttRow, bindTip, frame, textWidth, spread, crosshair, lines, legend, registerTable, refreshTable,
    partYear, MONTHS, leadGap, gapText, marginText, nPoints,
  } = window.OKA;

  const COUNTRY = new Map(DATA.country_stats.map((c) => [c.ISO_A2_EH, c]));
  const nameFor = (iso) => (COUNTRY.get(iso) || {}).Economy || iso;

  // Colours are read from style.css each time, so a theme switch only needs a redraw.
  let C;
  function readColors() {
    C = {
      income: Object.fromEntries(INCOME_ORDER.map((g) => [g, incomeColor(g)])),
      seq: [1, 2, 3, 4, 5].map((i) => tok(`--seq-${i}`)),
      div: [1, 2, 3, 4, 5].map((i) => tok(`--div-${i}`)),
      s1: tok("--series-1"), s2: tok("--series-2"),
      high: tok("--bloc-high"), dev: tok("--bloc-dev"), mixed: tok("--bloc-mixed"),
      muted: tok("--muted"), land: tok("--land"), surface: tok("--surface"), grid: tok("--grid"),
    };
  }
  readColors();

  // ---------------------------------------------------------------------
  // Shared state
  // ---------------------------------------------------------------------
  const state = {
    mapMode: "choropleth", // 'choropleth' | 'network' | 'lead'
    networkVariant: "network_full",
    leadKey: "first", // 'first' | 'last'
    yearMin: DATA.summary.year_min,
    yearMax: DATA.summary.year_max,
    activeIncome: new Set(INCOME_ORDER),
    pinned: null, // country highlighted in the rank charts
  };
  const isOn = (group) => !group || state.activeIncome.has(group);

  const fmtMonthYear = (iso) => {
    const d = new Date(iso + "T00:00:00");
    return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
  };
  const { year: PART_YEAR, note: partNote } = partYear(DATA.summary.date_max);
  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

  // ---------------------------------------------------------------------
  // KPI row (hero)
  // ---------------------------------------------------------------------
  function renderKPIRow() {
    const s = DATA.summary;
    const journals = Array.isArray(s.journal_names) ? s.journal_names : [s.journal_names];
    const list = ttTitle("Journals") + journals.map((j) => `<div class="tt-desc">${j}</div>`).join("");
    const tiles = [
      { label: "Publications", value: fmtCompact(s.total_publications) },
      { label: "Contributing authors", value: fmtCompact(s.total_authors) },
      { label: "Countries represented", value: fmtCompact(s.total_countries) },
      { label: "Institutions", value: fmtCompact(s.total_institutions) },
      { label: "Journals", value: fmtCompact(s.total_journals), tip: list },
      { label: "Coverage", value: `<span>${fmtMonthYear(s.date_min)} –</span> <span>${fmtMonthYear(s.date_max)}</span>`, text: true },
    ];
    const row = d3.select("#kpi-row").selectAll(".kpi").data(tiles).join("div").attr("class", (d) => "kpi" + (d.text ? " is-text" : ""));
    row.html((d) => `<dt>${d.label}</dt><dd>${d.value}</dd>`);
    const journalsTile = row.filter((d) => d.tip);
    journalsTile.select("dt").append("button").attr("type", "button").attr("class", "info-icon")
      .attr("data-tip", (d) => d.tip).attr("aria-label", `List of journals: ${journals.join(", ")}`).text("i");
    journalsTile
      .on("pointermove", (evt, d) => { if (evt.pointerType === "mouse" && !evt.target.closest(".info-icon")) showTooltip(d.tip, evt); })
      .on("pointerleave", (evt) => { if (evt.pointerType === "mouse") hideTooltip(); });
  }

  // ---------------------------------------------------------------------
  // World map: projection, base landmasses, zoom
  // ---------------------------------------------------------------------
  const svg = d3.select("#world-svg");
  const defs = svg.append("defs");
  const gZoom = svg.append("g").attr("id", "zoom-root");
  const gBase = gZoom.append("g");
  const gLand = gZoom.append("g").attr("class", "layer-land");
  const gChoropleth = gZoom.append("g").attr("class", "layer-choropleth");
  const gEdges = gZoom.append("g").attr("class", "layer-edges");
  const gNodes = gZoom.append("g").attr("class", "layer-nodes");
  let zoomK = 1;

  const zoomBehavior = d3.zoom()
    .scaleExtent([1, 8])
    .filter((event) => {
      if (event.type === "wheel") return event.ctrlKey || event.metaKey;
      if (event.type === "mousedown") return !event.button;
      // One finger scrolls the page until the map is zoomed in; two fingers always zoom.
      if (event.type === "touchstart") return event.touches.length > 1 || zoomK > 1;
      return true;
    })
    .on("zoom", (event) => {
      gZoom.attr("transform", event.transform);
      if (event.transform.k !== zoomK) {
        zoomK = event.transform.k;
        svg.style("touch-action", zoomK > 1 ? "none" : "pan-y");
        sizeNodes();
      }
    });

  let projection = d3.geoNaturalEarth1();
  let path = d3.geoPath(projection);
  let centroids = new Map(); // ISO_A2_EH -> [x, y]
  const featureByIso = new Map((WORLD.features || []).map((f) => [f.properties.ISO_A2_EH, f]));

  // Manual node positions [lon, lat], for countries whose polygon centroid
  // (pulled by overseas territories, or an odd shape) misses where the
  // country reads as being.
  const MANUAL_NODE_POSITIONS = {
    FR: [2.2137, 46.2276], // mainland France
    AU: [133.3917, -22.1583], // centre of Australia's bounding box
  };

  function fitProjection() {
    const el = document.getElementById("map-layer");
    const w = el.clientWidth, h = el.clientHeight;
    svg.attr("viewBox", `0 0 ${w} ${h}`);
    projection.fitExtent([[-w * .02, 10], [w * 1.02, h - 10]], WORLD);
    // On a tall panel the map sits a little above the middle, clear of the legend.
    const [tx, ty] = projection.translate();
    if (!isNarrow()) projection.translate([tx, ty - Math.max(0, h - w * .52) * .16]);
    path = d3.geoPath(projection);

    centroids = new Map();
    featureByIso.forEach((f, iso) => {
      const c = path.centroid(f);
      if (!Number.isNaN(c[0])) centroids.set(iso, c);
    });
    Object.entries(MANUAL_NODE_POSITIONS).forEach(([iso, lonLat]) => {
      const p = projection(lonLat);
      if (p) centroids.set(iso, p);
    });

    gBase.selectAll("path").data([d3.geoGraticule().step([30, 30])()]).join("path").attr("class", "map-graticule").attr("d", path);
    gLand.selectAll("path").data(WORLD.features).join("path").attr("class", "map-land").attr("d", path);

    zoomBehavior.translateExtent([[-w * .25, -h * .25], [w * 1.25, h * 1.25]]).extent([[0, 0], [w, h]]);
    svg.call(zoomBehavior.transform, d3.zoomIdentity);
    renderMapLayer();
  }

  // ---------------------------------------------------------------------
  // Layer 1: scholar output
  // ---------------------------------------------------------------------
  function aggregateCountryPubs(yearMin, yearMax) {
    const totals = new Map();
    DATA.country_year_stats.forEach((r) => {
      if (r.year >= yearMin && r.year <= yearMax) totals.set(r.ISO_A2_EH, (totals.get(r.ISO_A2_EH) || 0) + r.publications);
    });
    return totals;
  }

  function paintCountries(fill, hasValue, tip, incomeOf) {
    gEdges.selectAll("*").remove();
    gNodes.selectAll("*").remove();
    const paths = gChoropleth.selectAll("path").data(WORLD.features).join("path")
      .attr("class", "country-fill")
      .classed("has-value", hasValue)
      .classed("is-dimmed", (d) => { const g = incomeOf(d.properties.ISO_A2_EH); return g ? !state.activeIncome.has(g) : false; })
      .attr("d", path)
      .attr("fill", (d) => (hasValue(d) ? fill(d) : "transparent"))
      .style("pointer-events", "auto")
      .style("cursor", (d) => (hasValue(d) ? "pointer" : null));
    bindTip(paths, tip);
  }

  const dataIncome = (iso) => (COUNTRY.get(iso) || {})["Income group"];

  function renderChoropleth() {
    const totals = aggregateCountryPubs(state.yearMin, state.yearMax);
    const max = d3.max(Array.from(totals.values())) || 1;
    const lo = Math.log1p(1), hi = Math.max(Math.log1p(max), lo + 1e-6);
    const at = (v) => (Math.log1p(v) - lo) / (hi - lo);
    const ramp = d3.scaleLinear().domain([0, .25, .5, .75, 1]).range(C.seq).interpolate(d3.interpolateLab).clamp(true);
    const value = (d) => totals.get(d.properties.ISO_A2_EH);

    paintCountries((d) => ramp(at(value(d))), (d) => !!value(d), (d) => {
      const v = value(d);
      if (!v) return null;
      const m = COUNTRY.get(d.properties.ISO_A2_EH) || {};
      return ttTitle(m.Economy || d.properties.ADMIN)
        + ttRow(`Publications (${state.yearMin}–${state.yearMax})`, fmtCompact(v))
        + ttRow("Income group", m["Income group"] || "—");
    }, dataIncome);

    const stops = d3.range(0, 1.001, .1).map((t) => ramp(t)).join(", ");
    const marks = [1, ...[10, 100, 1000, 10000].filter((v) => v < max && at(v) > .1 && at(v) < .84), max];
    document.getElementById("map-legend").innerHTML = `
      <p class="ml-title">Publications, ${state.yearMin}–${state.yearMax}</p>
      <div class="ml-bar" style="background:linear-gradient(90deg, ${stops})"></div>
      <div class="ml-ticks">${marks.map((v, i) => `<span style="${i === marks.length - 1 && i ? "right:0" : `left:${at(v) * 100}%`}"${i && i < marks.length - 1 ? ' class="mid"' : ""}>${fmtCompact(v)}</span>`).join("")}</div>
      <div class="ml-row"><i class="sq" style="background:${C.land}"></i>No publications</div>`;
  }

  // ---------------------------------------------------------------------
  // Layer 2: co-authorship network
  // ---------------------------------------------------------------------
  // Competition ranking (ties share the better rank; matches the pandas
  // .rank(method="min") convention used elsewhere in this dashboard).
  function rankMap(nodes, key) {
    const valid = nodes.filter((n) => isNum(n[key]));
    const sorted = valid.slice().sort((a, b) => b[key] - a[key]);
    const map = new Map();
    let rank = 0, prevVal = null, seen = 0;
    sorted.forEach((n) => {
      seen++;
      if (n[key] !== prevVal) { rank = seen; prevVal = n[key]; }
      map.set(n.id, rank);
    });
    return map;
  }
  const fmtRank = (map, id) => (map.get(id) ? ` (#${map.get(id)})` : "");

  // Strongest collaborator per country (by co-authored-publication edge weight).
  function topCollaborators(net) {
    const top = new Map();
    net.edges.forEach((e) => {
      [[e.source, e.target], [e.target, e.source]].forEach(([from, to]) => {
        const cur = top.get(from);
        if (!cur || e.weight > cur.weight) top.set(from, { id: to, weight: e.weight });
      });
    });
    return top;
  }

  let rScale = d3.scaleSqrt();
  // Circles grow more slowly than the map, so a zoom pulls crowded countries apart.
  function sizeNodes() { gNodes.selectAll("circle").attr("r", (d) => rScale(d.size) / Math.sqrt(zoomK)); }

  function renderNetwork() {
    gChoropleth.selectAll("path").attr("fill", "transparent").classed("is-dimmed", false).classed("has-value", false)
      .style("pointer-events", "none");

    const net = DATA[state.networkVariant];
    const nodeById = new Map(net.nodes.map((n) => [n.id, n]));
    const small = isNarrow() ? .55 : 1;
    const sizeExtent = d3.extent(net.nodes, (n) => n.size);
    rScale = d3.scaleSqrt().domain([sizeExtent[0] || 1, sizeExtent[1] || 1]).range([small < 1 ? 1.8 : 2.5, 20 * small]);
    const wExtent = d3.extent(net.edges, (e) => e.weight);
    const wScale = d3.scaleLinear().domain([wExtent[0] || 1, wExtent[1] || 1]).range([.4, 4 * small]);
    const degRank = rankMap(net.nodes, "degree_centrality");
    const btwRank = rankMap(net.nodes, "betweenness_centrality");
    const clsRank = rankMap(net.nodes, "closeness_centrality");
    const pcRank = rankMap(net.nodes, "participation_coefficient");
    const topBy = topCollaborators(net);

    gEdges.selectAll("path").data(net.edges, (d) => d.source + "-" + d.target).join("path")
      .attr("class", "network-edge")
      .attr("d", (d) => {
        const a = centroids.get(d.source), b = centroids.get(d.target);
        if (!a || !b) return null;
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - Math.hypot(b[0] - a[0], b[1] - a[1]) * .06;
        return `M${a[0]},${a[1]} Q${mx},${my} ${b[0]},${b[1]}`;
      })
      .attr("stroke-width", (d) => wScale(d.weight))
      .attr("opacity", small < 1 ? .14 : .24)
      .classed("is-dimmed", (d) => {
        const a = nodeById.get(d.source), b = nodeById.get(d.target);
        return !(a && b && state.activeIncome.has(a.income_group) && state.activeIncome.has(b.income_group));
      });

    const nodes = gNodes.selectAll("circle").data(net.nodes.slice().sort((a, b) => b.size - a.size), (d) => d.id).join("circle").order()
      .attr("class", "network-node")
      .attr("cx", (d) => (centroids.get(d.id) || [null])[0])
      .attr("cy", (d) => (centroids.get(d.id) || [null, null])[1])
      .attr("fill", (d) => C.income[d.income_group] || C.muted)
      .classed("is-dimmed", (d) => !state.activeIncome.has(d.income_group))
      .style("display", (d) => (centroids.get(d.id) ? null : "none"));
    sizeNodes();
    bindTip(nodes, (d) => {
      const top = topBy.get(d.id);
      return ttTitle(nameFor(d.id))
        + ttRow("Publications", fmtCompact(d.size))
        + ttRow("Income group", d.income_group || "—")
        + ttRow("Degree centrality", fmtDec(d.degree_centrality, 3) + fmtRank(degRank, d.id))
        + ttRow("Betweenness", fmtDec(d.betweenness_centrality, 3) + fmtRank(btwRank, d.id))
        + ttRow("Closeness", fmtDec(d.closeness_centrality, 3) + fmtRank(clsRank, d.id))
        + ttRow("Participation coeff.", fmtDec(d.participation_coefficient, 3) + fmtRank(pcRank, d.id))
        + (top ? ttRow("Top collaborator", `${nameFor(top.id)} (${fmtCompact(top.weight)})`) : "");
    });

    document.getElementById("map-legend").innerHTML = `
      <p class="ml-title">Income group (node color)</p>
      <div class="ml-rows">${INCOME_ORDER.map((g) => `<div class="ml-row"><i class="swatch" style="background:${C.income[g]}"></i>${g}</div>`).join("")}</div>
      <p class="ml-title ml-size">Node size = publications</p>`;
  }

  // ---------------------------------------------------------------------
  // Layer 3: who leads. On papers written with another country: how often the
  // first or last author is from there, against the country's share of the
  // author list. Papers written inside one country are left out, because they
  // are led from there by definition. Only gaps larger than chance would usually
  // give are coloured. Only where author order means something.
  // ---------------------------------------------------------------------
  const MIN_JOINT = 20;
  const BIG_GAP = 10; // points above or below the share of authors
  const canLead = !!(LEAD && LEAD.order_informative);
  const leadPct = (c, k) => fmtShare(c[`joint_${k}`], c[`joint_${k}_known`]);
  const KEY_NAME = { first: "First authors", last: "Last authors" };
  const gapLine = (c, key) => {
    const g = leadGap(c, key);
    return g.clear
      ? `${g.points < 0 ? "Fewer" : "More"} ${key} authors than its share of authors, by ${nPoints(g.points, g.d).replace("point", "percentage point")}`
      : `${KEY_NAME[key]}: no clear difference from its share of authors`;
  };
  const enoughJoint = (c) => c.joint >= MIN_JOINT;

  function renderLead() {
    const by = new Map(LEAD.countries.map((c) => [c.iso, c])), key = state.leadKey;
    const get = (d) => by.get(d.properties.ISO_A2_EH);
    const color = (c) => {
      const { points, clear } = leadGap(c, key);
      if (!clear) return C.div[2];
      return Math.abs(points) < BIG_GAP ? C.div[points < 0 ? 1 : 3] : C.div[points < 0 ? 0 : 4];
    };

    const pat = defs.selectAll("pattern").data([0]).join("pattern").attr("id", "hatch").attr("patternUnits", "userSpaceOnUse")
      .attr("width", 5).attr("height", 5).attr("patternTransform", "rotate(45)");
    pat.html(`<rect width="5" height="5" fill="${C.land}"/><rect width="1.2" height="5" fill="${C.muted}" opacity=".7"/>`);

    paintCountries((d) => (enoughJoint(get(d)) ? color(get(d)) : "url(#hatch)"), (d) => !!get(d), (d) => {
      const c = get(d);
      if (!c) return null;
      return ttTitle(c.economy)
        + ttRow("Papers with another country", fmtInt(c.joint))
        + (enoughJoint(c)
          ? ttRow("Share of their authors", fmtShare(c.author_share, 1)) + ttRow("First author from here", leadPct(c, "first")) + ttRow("Last author from here", leadPct(c, "last"))
          : ttRow("First and last author", "too few papers"))
        + ttRow("Income group", c.income_group || "—")
        + (enoughJoint(c) ? `<div class="tt-line">${gapLine(c, key)}<br>${marginText(leadGap(c, key))}</div>` : "");
    }, (iso) => (by.get(iso) || {}).income_group);

    document.getElementById("map-legend").innerHTML = `
      <p class="ml-title">Fewer or more ${key} authors than the country’s share of authors on the same papers</p>
      <div class="ml-steps">${[0, 1, 3, 4].map((i) => `<i style="background:${C.div[i]}"></i>`).join("")}</div>
      <div class="ml-ticks">${[[25, `−${BIG_GAP}`], [50, "0"], [75, `+${BIG_GAP}`]].map(([at, t]) => `<span class="mid" style="left:${at}%">${t}</span>`).join("")}</div>
      <div class="ml-ends"><span>Fewer</span><span>percentage points</span><span>More</span></div>
      <div class="ml-row"><i class="sq" style="background:${C.div[2]}"></i>No clear difference</div>
      <div class="ml-row"><i class="sq hatch"></i>Fewer than ${MIN_JOINT} such papers</div>
      <div class="ml-row"><i class="sq" style="background:${C.land}"></i>No papers</div>`;
  }

  function renderMapLayer() {
    if (state.mapMode === "network") renderNetwork();
    else if (state.mapMode === "lead") renderLead();
    else renderChoropleth();
    refreshTable("map");
  }

  function mapTable() {
    const on = isOn;
    if (state.mapMode === "network") {
      const net = DATA[state.networkVariant], top = topCollaborators(net);
      return {
        caption: `Co-authorship network, ${VARIANT_LABELS[state.networkVariant]}`, text: [0, 1, 7],
        head: ["Country", "Income group", "Publications", "Degree centrality", "Betweenness", "Closeness", "Participation coeff.", "Top collaborator"],
        rows: net.nodes.filter((n) => on(n.income_group)).sort((a, b) => b.size - a.size).map((n) => [
          nameFor(n.id), n.income_group || "—", fmtInt(n.size), fmtDec(n.degree_centrality, 3), fmtDec(n.betweenness_centrality, 3),
          fmtDec(n.closeness_centrality, 3), fmtDec(n.participation_coefficient, 3), top.get(n.id) ? `${nameFor(top.get(n.id).id)} (${fmtInt(top.get(n.id).weight)})` : "—"]),
      };
    }
    if (state.mapMode === "lead") {
      return {
        caption: `Who leads on papers written with another country, countries with ${MIN_JOINT} or more`, text: [0, 1],
        head: ["Country", "Income group", "Joint papers", "Share of authors", "First", "Last", `${KEY_NAME[state.leadKey]} against share of authors, percentage points`],
        rows: LEAD.countries.filter((c) => enoughJoint(c) && on(c.income_group)).sort((a, b) => b.joint - a.joint).map((c) => [
          c.economy, c.income_group || "—", fmtInt(c.joint), fmtShare(c.author_share, 1), leadPct(c, "first"), leadPct(c, "last"), gapText(leadGap(c, state.leadKey))]),
      };
    }
    const totals = aggregateCountryPubs(state.yearMin, state.yearMax);
    return {
      caption: `Publications by country, ${state.yearMin}–${state.yearMax}`, text: [0, 1], head: ["Country", "Income group", "Publications"],
      rows: Array.from(totals).filter(([iso, v]) => v && on(dataIncome(iso))).sort((a, b) => b[1] - a[1]).map(([iso, v]) => [nameFor(iso), dataIncome(iso) || "—", fmtInt(v)]),
    };
  }

  // ---------------------------------------------------------------------
  // Trend line charts (publications / authors by income group)
  // ---------------------------------------------------------------------
  const TRENDS = [
    { id: "chart-trend-pubs", table: "trend-pubs", key: "publications", name: "Publications per year by income group" },
    { id: "chart-trend-authors", table: "trend-authors", key: "authors", name: "Contributing authors per year by income group" },
  ];
  function pivotTrend(key) {
    const rows = d3.rollup(DATA.yearly_trends[key], (v) => Object.fromEntries(v.map((r) => [r["Income group"], r[key]])), (r) => r.year);
    return Array.from(rows, ([year, vals]) => ({ year, ...vals })).sort((a, b) => a.year - b.year);
  }
  function renderTrendCharts() {
    TRENDS.forEach((t) => {
      const rows = pivotTrend(t.key);
      lines(t.id, {
        rows, name: t.name, height: 280, fmt: fmtCompact, endSwatch: true, dashedFrom: PART_YEAR && PART_YEAR - 1,
        series: INCOME_ORDER.map((g) => ({ key: g, label: g, color: C.income[g], end: shortIncome(g), dim: !state.activeIncome.has(g) })),
      });
      registerTable(t.table, () => ({ caption: t.name, head: ["Year", ...INCOME_ORDER], rows: rows.map((r) => [r.year, ...INCOME_ORDER.map((g) => fmtInt(r[g]))]) }));
    });
    setText("trend-note", partNote("Dashed lines:"));
  }

  // ---------------------------------------------------------------------
  // Collaboration equity: high-income only up, developing only down, and
  // mixed beside them. All three start at zero and share one scale.
  // ---------------------------------------------------------------------
  const EQUITY = [
    { key: "High only", label: "High-income only", color: () => C.high },
    { key: "Developing only", label: "Developing-country only", color: () => C.dev },
    { key: "Mixed", label: "Mixed group", color: () => C.mixed },
  ];
  // A bar from the zero line to y1, rounded only at its data end.
  function barPath(x, w, y0, y1) {
    const r = Math.min(4, w / 2, Math.abs(y1 - y0)), s = y1 < y0 ? 1 : -1;
    return `M${x},${y0}V${y1 + s * r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + s * r}V${y0}Z`;
  }
  function renderEquityChart() {
    const rows = DATA.collaboration_equity.slice().sort((a, b) => a.year - b.year);
    const up = d3.max(rows, (r) => Math.max(r["High only"] || 0, r["Mixed"] || 0));
    const down = d3.max(rows, (r) => r["Developing only"] || 0);
    const y = d3.scaleLinear().domain([-Math.max(down, up * .06) * 1.06, up * 1.06]).nice();
    const ticks = y.ticks(6);
    const f = frame("chart-equity", { height: 330, label: "Collaboration equity by year", margin: { top: 10, right: 9, bottom: 26, left: Math.ceil(textWidth(ticks.map((d) => fmtCompact(Math.abs(d))))) + 10 } });
    if (!f) return;
    const { g, innerW, innerH } = f;
    y.range([innerH, 0]);
    const y0 = y(0);
    const x = d3.scaleBand().domain(rows.map((r) => r.year)).range([0, innerW]).paddingInner(.24).paddingOuter(.1);
    g.append("g").selectAll("line").data(ticks).join("line").attr("class", "gridline").attr("x2", innerW).attr("y1", y).attr("y2", y);
    g.append("g").selectAll("text").data(ticks).join("text").attr("x", -8).attr("y", y).attr("dy", ".34em").attr("text-anchor", "end").text((d) => fmtCompact(Math.abs(d)));

    const bw = x.bandwidth(), gap = 2, w = Math.min(24, (bw - gap) / 2), off = (bw - (2 * w + gap)) / 2;
    const group = g.selectAll(".eq").data(rows).join("g").attr("class", "eq").attr("transform", (d) => `translate(${x(d.year) + off},0)`)
      .attr("opacity", (d) => (d.year === PART_YEAR ? .55 : 1));
    const min1 = (v, s) => (v ? s * Math.max(1.5, Math.abs(y(v) - y0)) : 0);
    group.append("path").attr("fill", C.high).attr("d", (d) => barPath(0, w, y0, y0 - min1(d["High only"], 1)));
    group.append("path").attr("fill", C.dev).attr("d", (d) => barPath(0, w, y0, y0 + min1(d["Developing only"], 1)));
    group.append("path").attr("fill", C.mixed).attr("d", (d) => barPath(w + gap, w, y0, y0 - min1(d["Mixed"], 1)));
    g.append("line").attr("class", "baseline").attr("x2", innerW).attr("y1", y0).attr("y2", y0);
    const every = Math.ceil(38 / x.step());
    g.append("g").selectAll("text").data(rows.filter((d, i) => (rows.length - 1 - i) % every === 0)).join("text")
      .attr("x", (d) => x(d.year) + bw / 2).attr("y", innerH + 18).attr("text-anchor", "middle").text((d) => d.year);
    crosshair(f, {
      x: (v) => x(v) + bw / 2, steps: rows.map((r) => r.year), name: "Collaboration equity by year", below: true,
      html: (v) => { const d = rows.find((r) => r.year === v); return ttTitle(v) + EQUITY.map((e) => ttRow(e.label, fmtCompact(d[e.key] || 0), e.color())).join(""); },
    });
    group.style("pointer-events", "none");
    legend("equity-legend", EQUITY.map((e) => ({ label: e.label, color: e.color() })), "sq");
    setText("equity-note", `All three bars use the same scale and start at the zero line. ${partNote("Lighter bars:")}`);
    registerTable("equity", () => ({ caption: "Publications by income mix of their authors", head: ["Year", ...EQUITY.map((e) => e.label)], rows: rows.map((r) => [r.year, ...EQUITY.map((e) => fmtInt(r[e.key] || 0))]) }));
  }

  // ---------------------------------------------------------------------
  // Income-group combinations (an UpSet chart on its side: one row each)
  // ---------------------------------------------------------------------
  function renderUpsetChart() {
    const combos = DATA.upset_combinations.slice().sort((a, b) => b.count - a.count).slice(0, 10);
    const narrow = isNarrow(), rowH = narrow ? 28 : 36;
    const colW = narrow ? 43 : 50;
    const left = colW * 4 + 8, valueW = Math.ceil(textWidth(combos.map((c) => fmtCompact(c.count)), 12, 600)) + 10;
    const f = frame("chart-upset", { height: 34 + combos.length * rowH + 6, label: "Income-group combinations", margin: { top: 34, right: valueW, bottom: 6, left } });
    if (!f) return;
    const { g, innerW } = f;
    const x = d3.scaleLinear().domain([0, d3.max(combos, (d) => d.count)]).range([0, innerW]);
    const cx = (i) => -left + colW * (i + .5);
    INCOME_ORDER.forEach((grp, i) => {
      const t = g.append("text").attr("class", "t2").attr("text-anchor", "middle").attr("y", -20).style("font-size", "11px");
      const parts = shortIncome(grp).split(" ");
      parts.forEach((p, j) => t.append("tspan").attr("x", cx(i)).attr("dy", j ? "1.1em" : parts.length === 1 ? "1.1em" : 0).text(p));
    });
    g.append("line").attr("class", "baseline").attr("y1", 0).attr("y2", combos.length * rowH);
    const row = g.selectAll(".combo").data(combos).join("g").attr("transform", (d, i) => `translate(0,${(i + .5) * rowH})`);
    row.each(function (combo) {
      const r = d3.select(this);
      const on = INCOME_ORDER.map((grp, i) => (combo[grp] ? i : -1)).filter((i) => i >= 0);
      if (on.length > 1) r.append("line").attr("x1", cx(on[0])).attr("x2", cx(on[on.length - 1])).attr("stroke", C.muted).attr("stroke-width", 2);
      INCOME_ORDER.forEach((grp, i) => r.append("circle").attr("cx", cx(i)).attr("r", combo[grp] ? 6 : 3.5).attr("fill", combo[grp] ? C.income[grp] : C.grid));
    });
    row.append("rect").attr("y", -9).attr("height", 18).attr("rx", 4).attr("width", (d) => Math.max(2, x(d.count))).attr("fill", C.s1);
    row.append("text").attr("class", "t1 b").attr("x", (d) => Math.max(2, x(d.count)) + 7).attr("dy", ".35em").text((d) => fmtCompact(d.count));
    bindTip(row.append("rect").attr("class", "hit").attr("x", -left).attr("y", -rowH / 2).attr("width", left + innerW + valueW).attr("height", rowH), (d) =>
      ttTitle(`${fmtCompact(d.count)} publications`) + INCOME_ORDER.filter((grp) => d[grp]).map((grp) => ttRow(grp, "", C.income[grp])).join(""));
    registerTable("upset", () => ({
      caption: "Multi-country publications by income groups represented, ten most frequent combinations", head: ["Income groups represented", "Publications"],
      rows: combos.map((c) => [INCOME_ORDER.filter((grp) => c[grp]).join(" + "), fmtInt(c.count)]),
    }));
  }

  // ---------------------------------------------------------------------
  // Network structure over time (cumulative, year by year)
  // ---------------------------------------------------------------------
  const VARIANT_LABELS = {
    network_full: "full period, 2015–2026",
    network_early_period: "early period, 2015–2019",
    network_lic_first_author: "low-income first-author only",
  };
  function updateNetworkVariantLabel() {
    setText("network-stats-variant-label", VARIANT_LABELS[state.networkVariant]);
    const mixed = LEAD && LEAD.journals;
    const alpha = LEAD && (!LEAD.order_informative || mixed) && state.networkVariant === "network_lic_first_author";
    document.querySelectorAll("[data-variant-note]").forEach((el) => {
      el.hidden = !alpha;
      el.textContent = !alpha ? "" : mixed ? `${mixed.left_out.length === 1 ? `One of the ${mixed.total} journals often lists` : `${mixed.left_out.length} of the ${mixed.total} journals often list`} authors alphabetically, so being first there can reflect a surname, not a leading role.`
        : "Authors in this field are mostly listed alphabetically, so being first here often reflects a surname, not a leading role.";
    });
  }

  function yearTable(key, caption, rows, series, fmt) {
    registerTable(key, () => ({ caption, head: ["Year", ...series.map((s) => s.label)], rows: rows.map((r) => [r.year, ...series.map((s) => (isNum(r[s.key]) ? (s.fmt || fmt)(r[s.key]) : "—"))]) }));
  }

  function renderNetworkTimeSeries() {
    const rows = DATA.network_yearly_stats;
    const d2 = (d) => d.toFixed(2);
    // Two measures with different units: two charts on the same years, never one with two axes.
    const nd = [{ key: "Nodes", label: "Nodes", color: C.s1, fmt: fmtCompact }, { key: "Density", label: "Density", color: C.s2, fmt: d2 }];
    const both = (row) => ttTitle(row.year) + nd.map((s) => ttRow(s.label, isNum(row[s.key]) ? s.fmt(row[s.key]) : "—", s.color)).join("");
    lines("chart-ts-nodes", { rows, series: [nd[0]], fmt: fmtCompact, height: 108, yTicks: 2, left: 38, tip: both, name: "Nodes by year" });
    lines("chart-ts-density", { rows, series: [nd[1]], fmt: d2, height: 108, yTicks: 2, left: 38, tip: both, name: "Density by year" });
    yearTable("ts-nodes-density", "Nodes and density of the cumulative network", rows, nd, d2);

    const sw = [{ key: "Small-World Coefficient", label: "Small-world", color: C.s1 }];
    lines("chart-ts-smallworld", { rows, series: sw, fmt: (d) => d.toFixed(1), height: 236, name: "Small-world coefficient by year" });
    yearTable("ts-smallworld", "Small-world coefficient of the cumulative network", rows, sw, (d) => d.toFixed(1));

    const cl = [{ key: "Average Clustering", label: "Avg. clustering", color: C.s1 }, { key: "Modularity Score", label: "Modularity", color: C.s2 }];
    lines("chart-ts-clustering", { rows, series: cl, fmt: d2, height: 212, name: "Average clustering and modularity by year" });
    legend("ts-legend-clustering", cl);
    yearTable("ts-clustering", "Average clustering and modularity of the cumulative network", rows, cl, d2);

    const ho = [{ key: "Homophily on Income group", label: "Income", color: C.s1 }, { key: "Homophily on Region", label: "Region", color: C.s2 }];
    lines("chart-ts-homophily", { rows, series: ho, fmt: d2, height: 212, name: "Homophily by income group and region, by year" });
    legend("ts-legend-homophily", ho);
    yearTable("ts-homophily", "Homophily of the cumulative network", rows, ho, d2);
  }

  // ---------------------------------------------------------------------
  // Concentration: collaboration topology, inequality within each bloc, and
  // centralisation over time. The whole section hides when data.js lacks it.
  // ---------------------------------------------------------------------
  function renderTopologyChart() {
    const byBucket = new Map(DATA.collaboration_topology.buckets.map((b) => [b.bucket, b]));
    const hi = byBucket.get("High only"), dev = byBucket.get("Developing only");
    if (!hi || !dev) return;
    const bars = [
      { label: "High-income ↔ high-income", short: "North–North", b: hi, color: C.high },
      { label: "LMIC ↔ LMIC", short: "South–South", b: dev, color: C.dev },
    ];
    const f = frame("chart-topology", { height: 148, label: "Multi-country works by bloc", margin: { top: 4, right: Math.ceil(textWidth(bars.map((d) => fmtInt(d.b.multi_country)), 14, 600)) + 14, bottom: 6, left: 0 } });
    const { g, innerW } = f;
    const x = d3.scaleLinear().domain([0, d3.max(bars, (d) => d.b.multi_country)]).range([0, innerW]);
    const row = g.selectAll(".topo").data(bars).join("g").attr("transform", (d, i) => `translate(0,${i * 72})`);
    const t = row.append("text").attr("y", 14);
    t.append("tspan").attr("class", "t1 b").style("font-size", "13px").text((d) => d.short);
    t.append("tspan").attr("dx", 8).text((d) => d.label);
    row.append("rect").attr("y", 25).attr("height", 24).attr("rx", 4).attr("width", (d) => Math.max(3, x(d.b.multi_country))).attr("fill", (d) => d.color);
    row.append("text").attr("class", "t1 b").style("font-size", "14px").attr("x", (d) => Math.max(3, x(d.b.multi_country)) + 9).attr("y", 37).attr("dy", ".35em").text((d) => fmtInt(d.b.multi_country));
    bindTip(row.append("rect").attr("class", "hit").attr("width", f.width).attr("height", 58), (d) =>
      ttTitle(d.short) + ttRow("Multi-country works", fmtInt(d.b.multi_country), d.color)
      + ttRow("Single-country works", fmtInt(d.b.works - d.b.multi_country)) + ttRow("Share collaborative", `${d.b.multi_country_pct}%`));
    registerTable("topology", () => ({
      caption: "Works by bloc", head: ["Authors based in", "Multi-country works", "Single-country works", "Share collaborative"],
      rows: bars.map((d) => [`${d.short} (${d.label})`, fmtInt(d.b.multi_country), fmtInt(d.b.works - d.b.multi_country), `${d.b.multi_country_pct}%`]),
    }));

    const tail = `Only <strong>${dev.multi_country_pct}%</strong> of works with no high-income author span more
      than one country &mdash; the rest is domestic output, not South&ndash;South collaboration.`;
    // Below ~30 South-South works the ratio is dominated by its denominator (a
    // single paper moves it by tens), so state the counts instead.
    const MIN_FOR_RATIO = 30;
    const note = document.getElementById("topology-note");
    if (dev.multi_country >= MIN_FOR_RATIO) {
      note.innerHTML = `High-income countries co-author with each other <strong>${(hi.multi_country / dev.multi_country).toFixed(0)}×</strong> more
        often than LMICs co-author with each other. ${tail}`;
    } else {
      note.innerHTML = `Across the whole period, ${dev.multi_country > 0 ? `just <strong>${fmtInt(dev.multi_country)}</strong> publications` : "<strong>no</strong> publication"} joined two or more LMICs,
        against <strong>${fmtInt(hi.multi_country)}</strong> joining two or more high-income countries. ${tail}`;
    }
  }

  function renderBlocConcentration() {
    const blocs = DATA.bloc_concentration;
    const colors = { "High income": C.high, "Non-high income": C.dev };
    const metrics = [
      { label: "Gini of output", html: (b) => b.gini.toFixed(3) },
      { label: "Top country", html: (b) => `${b.top1_pct}%<small>${b.top1_economy}</small>` },
      { label: "Top 3 countries", html: (b) => `${b.top3_pct}%` },
      { label: "Countries contributing", html: (b) => fmtInt(b.countries) },
    ];
    document.getElementById("bloc-concentration").innerHTML = `<table class="blocs">
      <thead><tr><td></td>${blocs.map((b) => `<th scope="col"><span class="legend-item"><i class="swatch" style="background:${colors[b.bloc] || C.s1}"></i>${b.bloc}</span></th>`).join("")}</tr></thead>
      <tbody>${metrics.map((m) => `<tr><th scope="row">${m.label}</th>${blocs.map((b) => `<td>${m.html(b)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }

  function renderConcentrationTimeSeries() {
    const rows = DATA.concentration_timeseries;
    const d2 = (d) => d.toFixed(2);
    // These indices move by hundredths: fit the axis to the data, padded, and
    // clamped to the index's own [0, 1] bounds.
    const fit = (keys, pad = .04) => {
      const v = rows.flatMap((r) => keys.map((k) => r[k])).filter(isNum);
      return [Math.max(0, d3.min(v) - pad), Math.min(1, d3.max(v) + pad)];
    };
    const gi = [{ key: "gini_high_income", label: "High income", color: C.high }, { key: "gini_non_high_income", label: "Non-high income", color: C.dev }];
    lines("chart-ts-gini", { rows, series: gi, fmt: d2, height: 230, yDomain: fit(gi.map((s) => s.key)), name: "Output Gini by income bloc and year" });
    legend("ts-legend-gini", gi);
    yearTable("ts-gini", "Output Gini, by income bloc", rows, gi, d2);
    const fr = [{ key: "freeman_centralisation", label: "Freeman centralisation", color: C.s1 }];
    lines("chart-ts-centralisation", { rows, series: fr, fmt: d2, height: 254, yDomain: fit([fr[0].key]), name: "Freeman centralisation by year" });
    yearTable("ts-centralisation", "Network centralisation (Freeman)", rows, fr, d2);
  }

  const hasConcentration = !!(DATA.collaboration_topology && DATA.bloc_concentration && DATA.concentration_timeseries);
  function renderConcentration() {
    if (!hasConcentration) return;
    renderTopologyChart();
    renderBlocConcentration();
    renderConcentrationTimeSeries();
  }

  // ---------------------------------------------------------------------
  // Centrality distributions: one histogram per measure, for the network
  // shown on the map
  // ---------------------------------------------------------------------
  const CENTRALITY_METRICS = [
    { key: "degree_centrality", title: "Degree centrality", metric: "degree" },
    { key: "betweenness_centrality", title: "Betweenness centrality", metric: "betweenness" },
    { key: "closeness_centrality", title: "Closeness centrality", metric: "closeness" },
    { key: "participation_coefficient", title: "Participation coefficient", metric: "participation" },
  ];
  const infoButton = (metric, title) => `<button type="button" class="info-icon" data-metric="${metric}" aria-label="What is ${title.toLowerCase()}?">i</button>`;

  function buildCards(hostId, metrics, prefix, svgPrefix) {
    const host = document.getElementById(hostId);
    if (host.children.length) return;
    host.innerHTML = metrics.map((m) => `<figure class="panel fig" data-table="${prefix}-${m.metric || m.key}">
      <figcaption class="fig-head"><h3>${m.title.replace(/ (\S+)$/, ' <span class="nb">$1')} ${infoButton(m.metric || m.key, m.title)}</span></h3></figcaption>
      <svg id="${svgPrefix}-${m.metric || m.key}" class="chart"></svg></figure>`).join("");
  }

  function renderCentralityDistributions() {
    buildCards("centrality-distributions", CENTRALITY_METRICS, "dist", "chart-dist");
    const nodes = DATA[state.networkVariant].nodes;
    CENTRALITY_METRICS.forEach((m) => {
      const values = nodes.map((n) => n[m.key]).filter(isNum);
      const bins = d3.bin().domain([0, 1]).thresholds(12)(values);
      const y = d3.scaleLinear().domain([0, d3.max(bins, (b) => b.length) || 1]).nice();
      const ticks = y.ticks(3).filter(Number.isInteger);
      const f = frame(`chart-dist-${m.metric}`, { height: 170, label: m.title, margin: { top: 10, right: 8, bottom: 24, left: Math.ceil(textWidth(ticks.map(fmtCompact))) + 10 } });
      const { g, innerW, innerH } = f;
      y.range([innerH, 0]);
      const x = d3.scaleLinear().domain([0, 1]).range([0, innerW]);
      g.append("g").selectAll("line").data(ticks).join("line").attr("class", "gridline").attr("x2", innerW).attr("y1", y).attr("y2", y);
      g.append("g").selectAll("text").data(ticks).join("text").attr("x", -8).attr("y", y).attr("dy", ".34em").attr("text-anchor", "end").text(fmtCompact);
      g.append("g").selectAll("path").data(bins.filter((b) => b.length)).join("path").attr("fill", C.s1)
        .attr("d", (d) => barPath(x(d.x0) + 1, Math.max(1, x(d.x1) - x(d.x0) - 2), innerH, y(d.length)));
      g.append("line").attr("class", "baseline").attr("x2", innerW).attr("y1", innerH).attr("y2", innerH);
      g.append("g").selectAll("text").data([0, .5, 1]).join("text").attr("x", x).attr("y", innerH + 17).attr("text-anchor", (d) => (d === 1 ? "end" : d ? "middle" : "start")).text((d) => d.toFixed(1));
      const range = (b) => `${b.x0.toFixed(1)}–${b.x1.toFixed(1)}`;
      const count = (b) => `${b.length} ${b.length === 1 ? "country" : "countries"}`;
      bindTip(g.append("g").selectAll("rect").data(bins).join("rect").attr("class", "hit").attr("x", (d) => x(d.x0)).attr("width", (d) => Math.max(0, x(d.x1) - x(d.x0))).attr("height", innerH),
        (b) => ttTitle(count(b)) + ttRow(m.title, range(b)));
      registerTable(`dist-${m.metric}`, () => ({ caption: `${m.title}, ${VARIANT_LABELS[state.networkVariant]}`, head: [m.title, "Countries"], rows: bins.map((b) => [range(b), fmtInt(b.length)]) }));
    });
  }

  // ---------------------------------------------------------------------
  // Rank charts: year-by-year trajectories, click a line to pin it
  // ---------------------------------------------------------------------
  const BUMP_METRICS = [
    { key: "degree", title: "Degree centrality" },
    { key: "betweenness", title: "Betweenness centrality" },
    { key: "closeness", title: "Closeness centrality" },
  ];
  const BUMP_RANK_CAP = 25;
  const TOP_N_BUMP = 10;
  const highlighters = new Map();
  function pin(country) {
    state.pinned = country;
    highlighters.forEach((fn) => fn(country));
    const sel = document.getElementById("bump-country");
    if (sel) sel.value = country || "";
  }

  // Income groups that have a line in at least one rank chart.
  const bumpGroups = () => { const has = new Set(BUMP_METRICS.flatMap((m) => DATA.bump_charts_multi[m.key].series.map((d) => d.income_group))); return INCOME_ORDER.filter((g) => has.has(g)); };

  function drawBumpTrajectoryChart(svgId, metric) {
    const bc = DATA.bump_charts_multi;
    const series = bc[metric.key];
    const narrow = isNarrow();
    const clampRank = (r) => Math.min(r, BUMP_RANK_CAP);
    const lastSet = new Set(series.last_top10);
    const wasTop = new Set(series.first_top10.filter((c) => !lastSet.has(c)));
    const groups = Array.from(d3.group(series.series, (d) => d.country), ([country, raw]) => {
      const rows = raw.slice().sort((a, b) => a.year - b.year), end = rows[rows.length - 1];
      return { country, rows, end, economy: end.economy, income: end.income_group, color: C.income[end.income_group] || C.muted,
        label: lastSet.has(country) || wasTop.has(country) ? `${end.rank}. ${end.economy}` : null, was: wasTop.has(country) ? `, was ${rows[0].rank}` : "" };
    });
    // All names sit on the right, so the lines get the rest of the width.
    const need = textWidth(groups.filter((d) => d.label).map((d) => d.label + d.was), 11.5) + 24;
    const f = frame(svgId, { height: narrow ? 390 : 430, label: `${metric.title}, rank by year`, margin: { top: 26, right: Math.min(Math.ceil(need), narrow ? 142 : document.getElementById(svgId).clientWidth > 600 ? 260 : 170), bottom: 24, left: 8 } });
    const { g, innerW, innerH, margin } = f;
    const years = d3.range(bc.first_year, bc.last_year + 1);
    const x = d3.scaleLinear().domain([bc.first_year, bc.last_year]).range([10, innerW - 6]);
    // Piecewise: the top 10 gets most of the height, ranks 11-25 share the
    // rest, because the story is who is in the top 10.
    const y = d3.scaleLinear().domain([1, TOP_N_BUMP, TOP_N_BUMP + 1, BUMP_RANK_CAP]).range([0, innerH * .63, innerH * .7, innerH - 6]);

    g.append("g").selectAll("line").data([1, 5, TOP_N_BUMP, 15, 20, BUMP_RANK_CAP]).join("line").attr("class", "gridline").attr("x2", innerW).attr("y1", y).attr("y2", y);
    const mid = (y(TOP_N_BUMP) + y(TOP_N_BUMP + 1)) / 2;
    g.append("line").attr("x2", innerW).attr("y1", mid).attr("y2", mid).attr("stroke", C.muted).attr("stroke-width", 1.5).attr("stroke-dasharray", "6 4");
    g.append("line").attr("class", "baseline").attr("x2", innerW).attr("y1", innerH).attr("y2", innerH);
    const every = Math.ceil(38 / (x(years[1]) - x(years[0])));
    g.append("g").selectAll("text").data(years.filter((yr, i) => (years.length - 1 - i) % every === 0)).join("text").attr("x", x).attr("y", innerH + 17).attr("text-anchor", "middle").text((d) => d);

    // Under the lines, so a click or hover meant for a line reaches it.
    crosshair(f, {
      x, steps: years, below: true, name: `${metric.title}, rank by year`,
      html: (yr) => ttTitle(yr) + series.series.filter((d) => d.year === yr && isOn(d.income_group)).sort((a, b) => a.rank - b.rank).map((d) => ttRow(d.economy, d.rank, C.income[d.income_group] || C.muted)).join(""),
    }).on("click.pin", () => pin(null));

    const lineFor = d3.line().x((d) => x(d.year)).y((d) => y(clampRank(d.rank)));
    groups.forEach((d) => {
      d.el = g.append("g").attr("class", "bump-series").datum(d);
      d.el.append("path").attr("class", "bump-line").attr("fill", "none").attr("stroke", d.color).attr("stroke-width", 2).attr("d", lineFor(d.rows));
      d.el.selectAll(null).data(d.rows).join("circle").attr("cx", (r) => x(r.year)).attr("cy", (r) => y(clampRank(r.rank))).attr("r", 2.6).attr("fill", d.color);
      // A wide invisible path, so a 2px line is still easy to hit.
      d.el.append("path").attr("class", "bump-hit").attr("fill", "none").attr("stroke", "transparent").attr("stroke-width", 12).attr("d", lineFor(d.rows));
    });

    const room = margin.right - 18;
    const items = spread(groups.filter((d) => d.label).sort((a, b) => a.end.rank - b.end.rank).map((d) => ({ d, y: y(clampRank(d.end.rank)) + (d.was ? 4 : 0) })), 14, innerH);
    const labels = g.selectAll(null).data(items).join("g").attr("class", "bump-label").attr("transform", (d) => `translate(${innerW + 6},${d.y})`);
    labels.append("rect").attr("y", -1.5).attr("width", 7).attr("height", 3).attr("rx", 1.5).attr("fill", (d) => d.d.color);
    labels.append("text").attr("class", "bump-label").attr("x", 11).attr("dy", ".35em").each(function ({ d }) {
      const fits = () => this.getComputedTextLength() <= room, full = d.label + d.was;
      let s = d.label + d.was; this.textContent = s;
      if (!fits() && d.was) { s = d.label; this.textContent = s; }
      while (s.length > 1 && !fits()) { s = s.slice(0, -1); this.textContent = s.trimEnd() + "…"; }
      if (this.textContent !== full) d3.select(this).append("title").text(full);
    }).classed("was", (d) => !!d.d.was);
    const none = g.append("text").attr("class", "bump-none").attr("text-anchor", "middle").attr("y", innerH * .4);
    none.selectAll("tspan").data(["No listed country is in the", "selected income groups"]).join("tspan").attr("x", innerW / 2).attr("dy", (d, i) => (i ? "1.35em" : 0)).text((d) => d);
    const badge = f.s.append("text").attr("class", "bump-badge").attr("x", margin.left + innerW).attr("y", 12);

    const highlight = (country) => {
      const here = country && groups.find((d) => d.country === country);
      const shown = (d) => (country ? d.country === country : isOn(d.income));
      groups.forEach((d) => d.el.attr("opacity", shown(d) ? 1 : .1).style("pointer-events", isOn(d.income) || shown(d) ? null : "none"));
      g.selectAll(".bump-line").attr("stroke-width", (d) => (country && d.country === country ? 3.5 : 2));
      labels.attr("opacity", ({ d }) => (shown(d) ? 1 : .2));
      none.attr("display", country || groups.some((d) => isOn(d.income)) ? "none" : null);
      badge.text(!country ? "" : here ? here.economy : "Not in this chart");
    };
    highlighters.set(svgId, highlight);
    const toggle = (country) => (evt) => { evt.stopPropagation(); pin(state.pinned === country ? null : country); };
    groups.forEach(({ country, el }) => {
      el.on("mouseenter", () => { if (!state.pinned) highlight(country); })
        .on("mouseleave", () => { if (!state.pinned) highlight(null); })
        .on("click", toggle(country));
    });
    labels.on("click", (evt, { d }) => toggle(d.country)(evt));
    highlight(state.pinned);

    registerTable(`bump-${metric.key}`, () => {
      const at = (d, yr) => d.rows.find((r) => r.year === yr);
      return {
        caption: `${metric.title}, rank by year`, head: ["Country", ...years],
        rows: groups.filter((d) => isOn(d.income)).sort((a, b) => a.end.rank - b.end.rank).map((d) => [d.economy, ...years.map((yr) => (at(d, yr) ? at(d, yr).rank : "—"))]),
      };
    });
  }

  function renderBumpCharts() {
    const bc = DATA.bump_charts_multi;
    setText("bump-first-label", bc.first_year);
    setText("bump-first-label-2", bc.first_year);
    setText("bump-last-label", bc.last_year);
    buildCards("bump-charts", BUMP_METRICS, "bump", "chart-bump");
    const sel = document.getElementById("bump-country");
    if (sel.options.length < 2) {
      const names = new Map(BUMP_METRICS.flatMap((m) => bc[m.key].series.map((d) => [d.country, d.economy])));
      Array.from(names).sort((a, b) => a[1].localeCompare(b[1])).forEach(([iso, name]) => sel.add(new Option(name, iso)));
      sel.addEventListener("change", () => pin(sel.value || null));
    }
    BUMP_METRICS.forEach((m) => drawBumpTrajectoryChart(`chart-bump-${m.key}`, m));
  }

  // ---------------------------------------------------------------------
  // Map controls
  // ---------------------------------------------------------------------
  // The same chips stand at the map, the trends and the rank charts: one filter, shown in each place.
  function renderIncomeChips() {
    d3.selectAll("[data-income-chips]").each(function () {
      d3.select(this).selectAll(".chip").data(this.dataset.incomeChips === "ranks" ? bumpGroups() : INCOME_ORDER).join("button")
        .attr("class", "chip").attr("type", "button")
        .attr("aria-pressed", (d) => String(isOn(d)))
        .html((d) => `<span class="swatch" style="background:${C.income[d]}"></span>${shortIncome(d)}`)
        .on("click", (evt, d) => {
          if (isOn(d)) {
            if (state.activeIncome.size > 1) state.activeIncome.delete(d);
          } else {
            state.activeIncome.add(d);
          }
          renderIncomeChips();
          renderMapLayer();
          renderTrendCharts();
          highlighters.forEach((fn) => fn(state.pinned));
          BUMP_METRICS.forEach((m) => refreshTable(`bump-${m.key}`));
        });
    });
  }

  function wireControls() {
    const modes = d3.selectAll("#map-mode-toggle button");
    const syncMode = () => {
      modes.attr("aria-pressed", function () { return String(this.dataset.mode === state.mapMode); });
      document.getElementById("network-variant-group").hidden = state.mapMode !== "network";
      document.getElementById("year-range-group").hidden = state.mapMode !== "choropleth";
      document.getElementById("lead-group").hidden = state.mapMode !== "lead";
    };
    const leadBtn = modes.filter(function () { return this.dataset.mode === "lead"; });
    if (!canLead) {
      leadBtn.attr("aria-disabled", "true").attr("aria-describedby", "lead-off-note");
      const note = document.getElementById("lead-off-note");
      note.hidden = false;
      note.textContent = LEAD ? "“Who leads” is off for this field: authors are usually listed alphabetically, so their order says little about who led." : "“Who leads” has no data for this field.";
    }
    if (canLead && LEAD.journals) {
      const { total, left_out: out } = LEAD.journals;
      document.querySelector("#lead-group .ctl-note").textContent += ` Uses ${total - out.length} of the ${total} journals: the other ${out.length === 1 ? "one often lists" : `${out.length} often list`} authors by surname.`;
    }
    modes.on("click", function () {
      if (this.getAttribute("aria-disabled") === "true") return;
      state.mapMode = this.dataset.mode;
      hideTooltip();
      syncMode();
      renderMapLayer();
    });
    syncMode();

    d3.selectAll("#lead-toggle button").on("click", function () {
      state.leadKey = this.dataset.lead;
      hideTooltip();
      d3.selectAll("#lead-toggle button").attr("aria-pressed", function () { return String(this.dataset.lead === state.leadKey); });
      renderMapLayer();
    });

    // Two selects, at the map and at the distributions, for the one network.
    const variants = d3.selectAll("[data-variant-select]");
    variants.on("change", function () {
      state.networkVariant = this.value;
      variants.property("value", this.value);
      renderMapLayer();
      updateNetworkVariantLabel();
      renderCentralityDistributions();
    });

    const minInput = document.getElementById("year-range-min"), maxInput = document.getElementById("year-range-max");
    const trackFill = document.getElementById("range-track-fill");
    const y0 = DATA.summary.year_min, y1 = DATA.summary.year_max;
    [minInput, maxInput].forEach((el) => { el.min = y0; el.max = y1; });
    minInput.value = y0; maxInput.value = y1;
    // The two thumbs stop at each other instead of crossing.
    function syncYearRange(evt) {
      if (+minInput.value > +maxInput.value) {
        if (evt && evt.target === maxInput) maxInput.value = minInput.value; else minInput.value = maxInput.value;
      }
      const lo = +minInput.value, hi = +maxInput.value;
      state.yearMin = lo; state.yearMax = hi;
      setText("year-range-min-label", lo);
      setText("year-range-max-label", hi);
      // With both thumbs at the far right, the left one must stay on top to be draggable.
      minInput.style.zIndex = lo > (y0 + y1) / 2 ? 2 : 1;
      maxInput.style.zIndex = 1;
      // A thumb's centre runs from 10px to width - 10px.
      const at = (v) => `calc(10px + ${(v - y0) / (y1 - y0)} * (100% - 20px))`;
      trackFill.style.left = at(lo);
      trackFill.style.right = `calc(100% - (10px + ${(hi - y0) / (y1 - y0)} * (100% - 20px)))`;
      if (evt && state.mapMode === "choropleth") renderMapLayer();
    }
    syncYearRange();
    minInput.addEventListener("input", syncYearRange);
    maxInput.addEventListener("input", syncYearRange);

    svg.call(zoomBehavior).style("touch-action", "pan-y");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const zoomTo = (fn, arg, ms) => (calm ? svg : svg.transition().duration(ms)).call(fn, arg);
    document.getElementById("zoom-in").addEventListener("click", () => zoomTo(zoomBehavior.scaleBy, 1.6, 200));
    document.getElementById("zoom-out").addEventListener("click", () => zoomTo(zoomBehavior.scaleBy, 1 / 1.6, 200));
    document.getElementById("zoom-reset").addEventListener("click", () => zoomTo(zoomBehavior.transform, d3.zoomIdentity, 250));
  }

  // ---------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------
  function renderCharts() {
    renderTrendCharts();
    renderEquityChart();
    renderUpsetChart();
    renderConcentration();
    renderNetworkTimeSeries();
    renderCentralityDistributions();
    renderBumpCharts();
  }

  if (!hasConcentration) {
    document.getElementById("panel-concentration").hidden = true;
    document.querySelectorAll('.toc a[href="#panel-concentration"]').forEach((a) => a.remove());
  }
  const generatedDate = new Date(DATA.generated_at);
  setText("generated-at", generatedDate.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }));
  setText("footer-cite-year", `(${generatedDate.getFullYear()})`);
  renderKPIRow();

  window.OKA.ready(() => {
    renderIncomeChips();
    wireControls();
    fitProjection();
    updateNetworkVariantLabel();
    registerTable("map", mapTable);
    renderCharts();
    // Colours only: zoom, filters and the open tables stay as they are.
    window.OKA.onTheme(() => { readColors(); renderIncomeChips(); renderMapLayer(); renderCharts(); });
    window.OKA.onResize(() => { fitProjection(); renderCharts(); });
  });
})();
