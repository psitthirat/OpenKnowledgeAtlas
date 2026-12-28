// Prototype: every article in the index, seen through seven lists.
// Data: data/world.json and data/countries.json, from scripts/export_world.py.
(async function () {
  "use strict";
  const { fmtInt, esc, ready, onResize, isNarrow, ttTitle, ttRow } = OKA;
  const $ = (id) => document.getElementById(id);
  const [W] = await Promise.all([fetch("data/world.json").then((r) => r.json()), new Promise((r) => ready(r))]);
  let byCountry = null; // loaded the first time a country is opened

  const M = W.meta, ORDER = M.order, at = Object.fromEntries(ORDER.map((k, i) => [k, i]));
  const LIST = {
    all: { name: "Everything in the index", what: "No list, no filter" },
    core: { name: "Leiden core journals", what: `The core set of the Leiden university ranking, ${Math.round(100 * M.english.core / M.total.core[0])}% in English` },
    doaj: { name: "DOAJ", what: "Open access journals only, worldwide" },
    scielo: { name: "SciELO", what: "Latin America, Spain, Portugal, South Africa", home: "BR" },
    jpps: { name: "JPPS", what: "Journals on African and Asian platforms", home: "NG" },
    sinta: { name: "SINTA", what: "Indonesia's national list", home: "ID" },
    tci: { name: "TCI", what: "Thailand's national list", home: "TH" },
  };
  const GROUP = { hi: "High-income countries", cn: "China", lm: "Other low- and middle-income countries", un: "No World Bank class" };
  const ONE = { hi: "High-income country", cn: "Upper-middle-income country, shown on its own here", lm: "Low- or middle-income country", un: "No World Bank class" };
  const country = new Map(W.countries.map((d) => [d.id, d])), subject = new Map(W.subjects.map((d) => [d.id, d]));
  const intl = (type) => { try { return new Intl.DisplayNames(["en"], { type }); } catch (e) { return { of: (c) => c }; } };
  const regions = intl("region"), tongues = intl("language");
  const cName = (c) => (country.has(c) ? country.get(c).name : regions.of(c));
  const the = (n) => (/^(United|Netherlands|Philippines|Bahamas|Maldives|Gambia|Comoros|Seychelles)/.test(n) ? "the " + n : n);
  const lName = (c) => { try { return tongues.of(c) || c; } catch (e) { return c; } };

  // Percentages: whole numbers, but never "0%" for something that exists or "100%" for less than all.
  const pct = (a, b) => {
    if (!b) return "—";
    const p = (100 * a) / b;
    if (p === 0) return "0%";
    if (p < 0.1) return "<0.1%";
    if (p < 1) return p.toFixed(1) + "%";
    if (p > 99.5 && p < 100) return ">99%";
    return Math.round(p) + "%";
  };
  const big = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " million" : fmtInt(n));
  const short = (n) => (n >= 9.995e5 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n));

  // A row is [articles, high-income, China, other low and middle income, unclassified, no country].
  // Articles without a country take their true share; the rest is split by country counts.
  function split(row) {
    const [n, hi, cn, lm, , no] = row, known = hi + cn + lm;
    if (!n) return { hi: 0, cn: 0, lm: 0, no: 0 };
    const u = no / n, k = known ? (1 - u) / known : 0;
    return { hi: hi * k, cn: cn * k, lm: lm * k, no: known ? u : 1 };
  }
  const bar = (row, scale = 1, inner) => {
    const s = split(row);
    return `<span class="bar" aria-hidden="true">${["hi", "cn", "lm", "no"].map((g) => {
      const w = 100 * s[g] * scale;
      return w > 0 ? `<i class="seg-${g}" style="width:${w.toFixed(2)}%">${inner ? inner(s[g]) : ""}</i>` : "";
    }).join("")}</span>`;
  };
  const UNIT = "Hatched: the true share of articles. Colours: the rest, divided by country counts, so an article with authors in several countries weighs more.";
  const splitText = (row) => { const s = split(row); return `high-income countries ${pct(s.hi, 1)}, China ${pct(s.cn, 1)}, other low- and middle-income countries ${pct(s.lm, 1)}, no country recorded ${pct(s.no, 1)}`; };
  const one = (g, v, w = 100) => `<span class="bar" aria-hidden="true"><i class="seg-${g}" style="width:${Math.min(100, w * v).toFixed(2)}%"></i></span>`;

  const params = new URLSearchParams(location.search);
  let judge = ORDER.includes(params.get("list")) ? params.get("list") : "all";
  let opened = null;
  function remember(push) {
    const p = new URLSearchParams();
    if (judge !== "all") p.set("list", judge);
    if (opened) p.set("open", opened);
    try { history[push ? "pushState" : "replaceState"]({ panel: !!push || !!(history.state && history.state.panel && opened) }, "", p.size ? "?" + p : location.pathname); } catch (e) { /* file:// */ }
  }

  // -------------------------------------------------------------- the lists
  const share = (k, c) => pct(country.get(c).n[at[k]], country.get(c).n[0]);
  const owner = (c) => { const n = the(country.get(c).name); return n + (/s$/.test(n) ? "'" : "'s"); };
  const what = (k) => LIST[k].what + (LIST[k].home ? `. Keeps ${share(k, LIST[k].home)} of ${owner(LIST[k].home)} articles` : "");
  $("t-total").textContent = big(M.total.all[0]);
  $("t-core").textContent = share("core", "ID"); $("t-sinta").textContent = share("sinta", "ID");
  $("judges").insertAdjacentHTML("beforeend", ORDER.map((k) => `<label class="judge"><input type="radio" name="judge" value="${k}"${k === judge ? " checked" : ""}><b>${LIST[k].name}</b><span class="pc">${pct(M.total[k][0], M.total.all[0])}</span><small>${what(k)}</small></label>`).join(""));
  $("judge-what").textContent = what(judge);
  $("sub-list").innerHTML = ORDER.map((k) => `<option value="${k}">${LIST[k].name}</option>`).join("");
  const key = (out) => ["hi", "cn", "lm"].map((g) => `<span class="legend-item"><span class="sq seg-${g}"></span>${GROUP[g]}</span>`).join("")
    + `<span class="legend-item"><span class="sq no"></span>No country recorded</span>${out ? `<span class="legend-item"><span class="sq seg-un"></span>Not classified</span><span class="legend-item"><span class="sq out"></span>${out}</span>` : ""}`;
  $("legend").innerHTML = key("Left out by the list");
  $("legend-2").innerHTML = key("") + `<span class="legend-item"><span class="sq out"></span>Left out by the list</span>`;

  // Countries named in the sentence above the map; their circles carry a name even when it does not fit inside.
  const NAMED = { all: ["NG", "ZA", "TH"], core: ["CN", "US", "BR", "TH", "ID"], doaj: ["CH", "BR", "CN", "ID", "IN"], scielo: ["BR", "MX", "ZA", "US"], jpps: ["NG", "ET", "ZA", "BD", "US"], sinta: ["ID", "MY", "TH", "US"], tci: ["TH", "ID", "US"] };
  function says() {
    const t = M.total[judge], a = M.total.all;
    if (judge === "all") return `With no list chosen, the largest circle belongs to no country: ${big(a[5])} articles, ${pct(a[5], a[0])} of the index, have no country on record.`;
    const who = NAMED[judge]
      .map((c) => country.get(c)).sort((x, y) => y.n[at[judge]] / y.n[0] - x.n[at[judge]] / x.n[0])
      .map((c) => `${pct(c.n[at[judge]], c.n[0])} of ${owner(c.id)}`);
    return `${judge === "core" ? "The Leiden list" : LIST[judge].name} keeps ${pct(t[0], a[0])} of the index. Of articles with a known country it keeps, for example, ${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}.`;
  }

  // ------------------------------------------------------------ the circles
  // Positions start from the country's place on an equal-area map and are pushed apart until none overlap.
  const NOWHERE = { id: "NONE", name: "No country recorded", g: "no", n: ORDER.map((k) => M.total[k][5]) };
  let nodes = [], pen = null;
  function layout(w, h) {
    const f = (w < 600 ? 0.3 : 0.31) * w * h / (d3.sum(W.countries, (d) => d.n[0]) + NOWHERE.n[0]);
    const R = (n) => Math.sqrt((n * f) / Math.PI);
    // Fit to where people live, not to the whole sphere: no room is spent on Antarctica.
    const p = d3.geoEqualEarth().rotate([-11, 0]).fitExtent(w < 600 ? [[w * .04, h * .06], [w * .96, h * .66]] : [[w * .05, h * .1], [w * .95, h * .93]], { type: "MultiPoint", coordinates: [[-125, 40], [172, -41], [-70, -48], [20, 66], [150, 60], [178, -18]] });
    nodes = W.countries.map((d) => { const [x, y] = p(d.xy); return { d, r: Math.max(1.6, R(d.n[0])), hx: x, hy: y, x, y }; });
    const rn = R(NOWHERE.n[0]);
    const none = { d: NOWHERE, r: rn, x: w * (w < 600 ? 0 : .05) + rn + 3, y: h - rn - 3 };
    none.hx = none.x; none.hy = none.y; none.fx = none.x; none.fy = none.y;
    nodes.unshift(none);
    const inside = () => nodes.forEach((n) => { if (n.fx === undefined) { n.x = Math.max(n.r + 2, Math.min(w - n.r - 2, n.x)); n.y = Math.max(n.r + 2, Math.min(h - n.r - 2, n.y)); } });
    const sim = d3.forceSimulation(nodes).force("x", d3.forceX((n) => n.hx).strength(.12)).force("y", d3.forceY((n) => n.hy).strength(.12))
      .force("c", d3.forceCollide((n) => n.r + 1.1).iterations(4)).stop();
    for (let i = 0; i < 260; i++) { sim.tick(); inside(); }
  }
  const keptR = (n) => n.r * Math.sqrt(n.d.n[at[judge]] / n.d.n[0]);
  const tip = (d) => ttTitle(esc(d.name)) + ttRow("Articles, 2015 to 2025", fmtInt(d.n[0]))
    + (judge === "all" ? "" : ttRow("Kept by this list", `${fmtInt(d.n[at[judge]])} (${pct(d.n[at[judge]], d.n[0])})`));

  function drawMap() {
    const box = $("circles"), w = Math.round(box.getBoundingClientRect().width), narrow = w < 600;
    const h = narrow ? Math.round(w * 1.04) : Math.round(Math.max(400, Math.min(w * .6, window.innerHeight - 440, 640)));
    box.setAttribute("viewBox", `0 0 ${w} ${h}`); box.style.height = h + "px";
    layout(w, h);
    const svg = d3.select(box); svg.selectAll("*").remove();
    const pat = svg.append("defs").append("pattern").attr("id", "hatch").attr("width", 7).attr("height", 7).attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)");
    pat.append("rect").attr("width", 7).attr("height", 7).style("fill", "var(--surface-2)");
    pat.append("rect").attr("width", 1.8).attr("height", 7).style("fill", "var(--muted)");
    // Largest first in the tab order; small circles are drawn last so they stay on top.
    pen = svg.selectAll("g.c").data(nodes).join("g").attr("class", "c").attr("transform", (n) => `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`)
      .attr("tabindex", (n, i) => (i < 21 ? 0 : -1)).attr("role", "button");
    pen.append("circle").attr("class", "whole").attr("r", (n) => n.r);
    pen.append("circle").attr("class", "kept").style("fill", (n) => (n.d.g === "no" ? "url(#hatch)" : n.d.g === "un" ? "var(--muted)" : `var(--g-${n.d.g})`)).attr("r", keptR);
    pen.filter((n) => n.r < 11).append("circle").attr("r", (n) => Math.min(12, n.r + 5)).style("fill", "transparent").lower();
    pen.each(function (n) {
      const g = d3.select(this), name = { US: narrow ? "US" : "United States", GB: "UK", KR: "S. Korea" }[n.d.id] || n.d.name;
      if (n.d.g === "no") {
        ["No country", "recorded"].forEach((t, i) => g.append("text").attr("y", i * 15 - 8).style("font-size", narrow ? "12px" : "14px").text(t));
        g.append("text").attr("class", "sub").attr("y", 25).style("font-size", narrow ? "11px" : "13px").text(short(n.d.n[0]));
      } else {
        const size = n.r > 40 ? 14 : 11.5;
        if (n.r * 2.2 > name.length * size * .54 && n.r > 11) g.append("text").attr("y", size * .35).style("font-size", size + "px").text(name);
        else if (Object.values(NAMED).flat().includes(n.d.id)) g.append("text").attr("class", "called").attr("y", n.r > 17 ? 4 : n.r + 11).style("font-size", "11.5px").text(name);
      }
    });
    pen.on("pointermove", (evt, n) => { if (evt.pointerType === "mouse") showTooltip(tip(n.d), evt); })
      .on("pointerleave", hideTooltip)
      .on("focus", function (evt, n) { if (this.matches(":focus-visible")) showTooltipAt(tip(n.d), this); }).on("blur", hideTooltip)
      .on("click", (evt, n) => { hideTooltip(); open(n.d.id); })
      .on("keydown", (evt, n) => { if (evt.key === "Enter" || evt.key === " ") { evt.preventDefault(); hideTooltip(); open(n.d.id); } });
    nameCircles();
  }
  function nameCircles() {
    pen.select("text.called").style("display", (n) => (NAMED[judge].includes(n.d.id) ? null : "none"));
    pen.filter((n) => NAMED[judge].includes(n.d.id)).raise();
    // Where two names would touch, the country named in the sentence wins, then the larger circle.
    const taken = [];
    pen.nodes().map((el) => ({ el, n: el.__data__ })).filter((o) => o.el.querySelector("text") && o.el.querySelector("text").style.display !== "none")
      .sort((a, b) => (b.n.d.g === "no") - (a.n.d.g === "no") || NAMED[judge].includes(b.n.d.id) - NAMED[judge].includes(a.n.d.id) || b.n.r - a.n.r)
      .forEach(({ el, n }) => el.querySelectorAll("text").forEach((s) => {
        s.style.visibility = "";
        const b = s.getBBox(), q = { l: n.x + b.x, r: n.x + b.x + b.width, t: n.y + b.y + 2, b: n.y + b.y + b.height - 2 };
        if (n.d.g !== "no" && taken.some((o) => q.l < o.r && o.l < q.r && q.t < o.b && o.t < q.b)) s.style.visibility = "hidden"; else taken.push(q);
      }));
    pen.attr("aria-label", (n) => `${n.d.name}, ${fmtInt(n.d.n[0])} articles` + (judge === "all" ? "" : `, ${pct(n.d.n[at[judge]], n.d.n[0])} kept by ${LIST[judge].name}`));
  }

  // ----------------------------------------------------- side by side, tables
  const drawLists = () => { $("lists").innerHTML = `<div class="lrow head" aria-hidden="true"><span>Counted by</span><span class="num">Articles</span><span>Where the authors work</span><span class="num">In English</span></div><p class="on-phone lrow-cap">Where the authors work</p>`
    + ORDER.map((k) => { const t = M.total[k]; return `<div class="lrow"><b>${LIST[k].name}</b><span class="num">${short(t[0])}</span>${bar(t, 1, (v) => (v >= (isNarrow() ? .115 : .055) ? `<span>${pct(v, 1)}</span>` : ""))}<span class="vh">${splitText(t)}</span><span class="num en"><span class="lab">In English: </span>${pct(M.english[k], t[0])}</span></div>`; }).join("")
    + `<div class="legend">${key("")}</div><p class="fig-note">${UNIT}</p>`; };

  $("country-table").addEventListener("toggle", function () {
    const host = this.querySelector(".w-scroll");
    if (!this.open || host.firstChild) return;
    host.innerHTML = `<table><thead><tr><th scope="col">Country</th><th scope="col">Articles</th>${ORDER.slice(1).map((k) => `<th scope="col">${LIST[k].name}</th>`).join("")}</tr></thead><tbody>${W.countries.map((d) =>
      `<tr><th scope="row">${esc(d.name)}</th><td>${fmtInt(d.n[0])}</td>${d.n.slice(1).map((v) => `<td>${pct(v, d.n[0])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  });

  // ---------------------------------------------------------- the 250 subjects
  const q = $("sub-filter"), sort = $("sub-sort");
  function subjects() {
    const j = at[judge], text = q.value.trim().toLowerCase();
    $("sub-list").value = judge;
    sort.querySelector('[value="kept"]').disabled = judge === "all";
    if (judge === "all" && sort.value === "kept") sort.value = "field";
    const kept = (s) => s.n[j][0] / s.n[0][0], no = (s) => s.n[0][5] / s.n[0][0];
    const list = W.subjects.filter((s) => !text || s.name.toLowerCase().includes(text) || s.field.toLowerCase().includes(text));
    const value = (s) => (sort.value === "no" ? pct(s.n[0][5], s.n[0][0]) : judge === "all" ? short(s.n[0][0]) : pct(s.n[j][0], s.n[0][0]));
    const say = (s) => (judge === "all" ? `${fmtInt(s.n[0][0])} articles, ${splitText(s.n[0])}` : `${pct(s.n[j][0], s.n[0][0])} kept by ${LIST[judge].name}`);
    const row = (s) => `<button type="button" class="srow" data-s="${s.id}"><span>${esc(s.name)}</span>${sort.value === "no" ? bar(s.n[0]) : bar(s.n[j], kept(s))}<span class="v" aria-hidden="true">${value(s)}</span><span class="vh">${say(s)}</span></button>`;
    let html;
    const wasOpen = new Set(Array.from($("index").querySelectorAll("details[open] h3"), (h) => h.textContent));
    if (sort.value === "field") {
      const by = d3.rollups(list, (v) => v.sort((a, b) => b.n[0][0] - a.n[0][0]), (s) => s.field).sort((a, b) => d3.sum(b[1], (s) => s.n[0][0]) - d3.sum(a[1], (s) => s.n[0][0]));
      html = by.map(([f, v]) => (isNarrow()
        ? `<details class="grp"${text ? " open" : ""}><summary><h3>${esc(f)}</h3><span>${v.length}</span></summary>${v.map(row).join("")}</details>`
        : `<div class="grp"><h3>${esc(f)}</h3>${v.map(row).join("")}</div>`)).join("");
    } else html = list.sort((a, b) => (sort.value === "no" ? no(b) - no(a) : kept(a) - kept(b))).map(row).join("");
    $("index").innerHTML = html;
    if (!text) $("index").querySelectorAll("details").forEach((d) => { if (wasOpen.has(d.querySelector("h3").textContent) && wasOpen.size < 26) d.open = true; });
    $("index-empty").hidden = list.length > 0;
    $("index-key").textContent = (list.length < W.subjects.length ? `${list.length} of ${W.subjects.length} subjects. ` : "") + "At the right of each row: "
      + (sort.value === "no" ? "the share without a country, in the whole index." : judge === "all" ? "the number of articles." : `the share ${LIST[judge].name} ${judge === "core" ? "keep" : "keeps"}.`);
  }
  q.addEventListener("input", subjects); sort.addEventListener("change", subjects);
  $("index").addEventListener("click", (evt) => { const b = evt.target.closest("[data-s]"); if (b) open(b.dataset.s); });
  $("index").addEventListener("pointermove", (evt) => {
    const b = evt.pointerType === "mouse" && evt.target.closest("[data-s]");
    if (!b) return hideTooltip();
    const s = subject.get(b.dataset.s), x = split(s.n[0]);
    showTooltip(ttTitle(esc(s.name)) + ttRow("Articles", fmtInt(s.n[0][0])) + ttRow("High-income", pct(x.hi, 1)) + ttRow("China", pct(x.cn, 1)) + ttRow("Other low and middle", pct(x.lm, 1)) + ttRow("No country", pct(x.no, 1))
      + (judge === "all" ? "" : `<div class="tt-line">${pct(s.n[at[judge]][0], s.n[0][0])} kept by ${LIST[judge].name}</div>`), evt);
  });
  $("index").addEventListener("pointerleave", hideTooltip);

  // ------------------------------------------------------------- absence
  const L = M.languages;
  $("miss-1").innerHTML = `${big(M.total.all[5])} articles are in the index with no country for any author. How often that happens depends on the language.`;
  $("lang-chart").innerHTML = L.slice(0, 12).slice().sort((a, b) => b[2] / b[1] - a[2] / a[1]).map(([c, n, u]) => `<div class="lg"><span>${lName(c)}</span>${one("no", u / n)}<span>${pct(u, n)}</span></div>`).join("")
    + `<p class="fig-note">Share of articles without a country, in the twelve languages with most articles.</p>`;

  // -------------------------------------------------------------- the drawer
  const drawer = $("drawer");
  const listRows = (n, g) => ORDER.slice(1).map((k) => `<div class="drow"><span>${LIST[k].name}</span>${one(g, n[at[k]] / n[0])}<span>${pct(n[at[k]], n[0])}</span></div>`).join("");
  function subjectPage(s) {
    const known = d3.sum(s.n[0].slice(1, 5)), t = s.n[0], max = s.top.length ? s.top[0][1] : 1;
    return `<h2 id="d-title">${esc(s.name)}</h2><p class="d-sub">${esc(s.field)}</p>
      <p class="d-big">${fmtInt(t[0])} articles, 2015 to 2025. ${pct(t[5], t[0])} have no country on record.</p>${bar(t)}
      <div class="legend">${key("")}</div><p class="fig-note">${UNIT}</p>
      <p class="d-flag">An automatic count. No expert has checked this subject yet.</p>
      <h3>How much each list keeps</h3>${listRows(s.n.map((r) => r[0]), "any")}
      <h3>Where the authors work</h3>${s.top.map(([c, v]) => `<div class="drow"><button type="button" data-open="${c}">${esc(cName(c))}</button>${one((country.get(c) || { g: "un" }).g, v / max)}<span>${short(v)}</span></div>`).join("")}
      <p class="fig-note">The ten countries on most articles. All countries together: ${fmtInt(known)} country counts.</p>
      <h3>Languages</h3>${s.lang.filter(([c]) => c !== "unknown").map(([c, v]) => `<div class="drow"><span>${lName(c)}</span>${one("any", v / t[0])}<span>${pct(v, t[0])}</span></div>`).join("")}`;
  }
  async function countryPage(d) {
    if (d.g === "no") {
      const top = W.subjects.filter((s) => s.n[0][0] >= 50000).sort((a, b) => b.n[0][5] / b.n[0][0] - a.n[0][5] / a.n[0][0]).slice(0, 10);
      return `<h2 id="d-title">No country recorded</h2><p class="d-sub">${fmtInt(d.n[0])} articles, 2015 to 2025</p>
        <p class="d-big">These articles are in the index, but it holds no country for any of their authors. They come from somewhere. The record doesn't say where.</p>
        <h3>How much each list keeps</h3>${listRows(d.n, "no")}
        <h3>Subjects where it happens most</h3>${top.map((s) => `<div class="drow"><button type="button" data-open="${s.id}">${esc(s.name)}</button>${one("no", s.n[0][5] / s.n[0][0])}<span>${pct(s.n[0][5], s.n[0][0])}</span></div>`).join("")}
        <p class="fig-note">Subjects with at least 50,000 articles.</p>`;
    }
    byCountry = byCountry || await fetch("data/countries.json").then((r) => r.json());
    const v = byCountry.n[d.id] || [], ids = byCountry.subjects, sum = d3.sum(v) || 1;
    const all = d3.sum(W.subjects, (s) => d3.sum(s.n[0].slice(1, 5)));
    const rows = ids.map((id, i) => { const s = subject.get(id); return { s, n: v[i] || 0, x: ((v[i] || 0) / sum) / (d3.sum(s.n[0].slice(1, 5)) / all) }; });
    const top = rows.slice().sort((a, b) => b.n - a.n).slice(0, 8).filter((r) => r.n), more = rows.filter((r) => r.n >= Math.max(100, .002 * sum)).sort((a, b) => b.x - a.x).slice(0, 6);
    return `<h2 id="d-title">${esc(d.name)}</h2><p class="d-sub">${ONE[d.g]}</p>
      <p class="d-big">${fmtInt(d.n[0])} articles, 2015 to 2025, with at least one author recorded as working here. Work from ${esc(the(d.name))} can also sit among the ${big(NOWHERE.n[0])} articles with no country, so the shares below may be too high.</p>
      <h3>How much each list keeps</h3>${listRows(d.n, d.g)}<p class="fig-note">A small share shows what a list covers, not how good its journals are.</p>
      <h3>Largest subjects</h3>${top.map((r) => `<div class="drow"><button type="button" data-open="${r.s.id}">${esc(r.s.name)}</button>${one(d.g, r.n / top[0].n)}<span>${short(r.n)}</span></div>`).join("")}
      ${more.length ? `<h3>Where it publishes more than most</h3>${more.map((r) => `<div class="drow"><button type="button" data-open="${r.s.id}">${esc(r.s.name)}</button>${one(d.g, r.x / more[0].x)}<span>${r.x.toFixed(1)}×</span></div>`).join("")}
      <p class="fig-note">This subject's share of the country's articles, against its share of the world's.</p>` : ""}`;
  }
  async function open(id, fromHistory) {
    const s = subject.get(id), c = id === "NONE" ? NOWHERE : country.get(id);
    if (!s && !c) return;
    const html = s ? subjectPage(s) : await countryPage(c);
    $("d-body").innerHTML = html;
    const fresh = !drawer.open;
    if (fresh) drawer.showModal();
    drawer.scrollTop = 0; opened = id;
    if (!fromHistory && !leaving) remember(fresh);
  }
  drawer.addEventListener("click", (evt) => {
    const b = evt.target.closest("[data-open]");
    if (b) return void open(b.dataset.open);
    if (evt.target.closest(".d-close") || (evt.target === drawer && evt.clientX < drawer.getBoundingClientRect().left)) drawer.close();
  });
  // Opening a panel adds a step to the history, so Back closes it, and closing it takes that step away again.
  // history.back() answers later, so a panel opened in between is written down when the answer comes.
  let leaving = false;
  drawer.addEventListener("close", () => {
    if (!opened) return;
    opened = null;
    if (leaving) return;
    if (history.state && history.state.panel) { leaving = true; history.back(); } else remember();
  });
  window.addEventListener("popstate", () => {
    if (leaving) { leaving = false; remember(!!opened); return; }
    const id = new URLSearchParams(location.search).get("open");
    if (id) open(id, true);
    else { opened = null; if (drawer.open) drawer.close(); remember(); }
  });

  $("lists-say").textContent = `A small share shows what a list covers, not how good its journals are. A national list covers mostly national work. The Leiden list keeps ${pct(M.total.core[0], M.total.all[0])} of the index, and ${pct(M.english.core, M.total.core[0])} of what it keeps is in English.`;

  // -------------------------------------------------------------- the search
  // A country or a subject opens its page; a whole field ("Nursing") filters the list of subjects.
  const names = [...W.countries, ...W.subjects].map((d) => ({ id: d.id, name: d.name, low: d.name.toLowerCase() }));
  names.push(...Array.from(new Set(W.subjects.map((s) => s.field)), (f) => ({ field: f, name: f, low: f.toLowerCase() })));
  $("search-list").innerHTML = names.map((d) => `<option value="${esc(d.name)}">`).join("");
  const ALIAS = { usa: "US", us: "US", america: "US", uk: "GB", britain: "GB", "great britain": "GB", england: "GB", uae: "AE", korea: "KR", turkey: "TR", "ivory coast": "CI", burma: "MM", swaziland: "SZ", "czech republic": "CZ",
    holland: "NL", "cape verde": "CV", "east timor": "TL", drc: "CD", "democratic republic of the congo": "CD", macedonia: "MK", vatican: "VA", aotearoa: "NZ" };
  const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[’']/g, " ").replace(/\s+/g, " ").trim();
  names.forEach((d) => { d.low = plain(d.name); });
  function find(text) {
    const t = plain(text).replace(/^the /, "");
    if (!t) return null;
    if (ALIAS[t]) return names.find((d) => d.id === ALIAS[t]);
    return names.find((d) => d.low === t) || names.find((d) => d.low === "general " + t) || (t.length > 2 && names.find((d) => d.low.startsWith(t)))
      || (t.length > 3 && names.find((d) => (" " + d.low).includes(" " + t))) || null;
  }
  $("search-form").addEventListener("submit", (evt) => {
    evt.preventDefault();
    const hit = find($("search").value);
    $("search-msg").textContent = hit || !$("search").value.trim() ? "" : "No country, subject or field has that name. Check the spelling, or look in the lists below.";
    if (hit && hit.id) open(hit.id);
    else if (hit) { q.value = hit.field; subjects(); $("subjects").scrollIntoView(); }
  });
  $("search").addEventListener("input", () => { $("search-msg").textContent = ""; });

  // ---------------------------------------------------------- the switch
  function set(k) {
    judge = k;
    document.querySelector(`#judges input[value="${k}"]`).checked = true;
    $("says").textContent = says(); $("judge-what").textContent = what(k);
    pen.select(".kept").attr("r", keptR); nameCircles();
    subjects(); remember();
  }
  $("judges").addEventListener("change", (evt) => set(evt.target.value));
  $("sub-list").addEventListener("change", (evt) => set(evt.target.value));

  const day = new Date(M.date + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const onDay = (k) => (M.lists[k].version ? new Date(M.lists[k].version + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "undated");
  $("how-lists").innerHTML = `<b>Lists.</b> The 2026 editions held by OpenAlex: Leiden core (${onDay("core")}), DOAJ (${onDay("doaj")}), SciELO (${onDay("scielo")}), JPPS with one star or more (${onDay("jpps")}), SINTA ranks 1 to 6 (${onDay("sinta")}), TCI tiers 1 and 2 (${onDay("tci")}). Each is applied to all eleven years: a journal that joined last year counts from 2015, and one that was dropped is missing from every year.`;
  const inSubject = d3.sum(W.subjects, (s) => s.n[0][0]);
  $("how-source").innerHTML = `<b>Source.</b> OpenAlex, counted on ${day}: every record of type "article" published from 2015 to 2025, in any language, ${fmtInt(M.total.all[0])} in all. ${pct(inSubject, M.total.all[0])} of them have a subject.`;

  $("says").textContent = says();
  drawMap(); drawLists(); subjects();
  onResize(() => { drawMap(); drawLists(); subjects(); });
  const first = params.get("open");
  if (first) open(first, true);
})();
