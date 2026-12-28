// Every article in the index, seen through seven lists.
// Data: data/world.json, data/countries.json and data/ties.json, from scripts/export_world.py.
(async function () {
  "use strict";
  const { fmtInt, esc, ready, onResize, isNarrow, ttTitle, ttRow } = OKA;
  const $ = (id) => document.getElementById(id);
  const HERE = document.querySelector('script[src*="world.js"]').src, TH = document.documentElement.lang === "th", T = window.WORLD_TEXT[TH ? "th" : "en"];
  const load = (f) => fetch(new URL("data/" + f, HERE)).then((r) => r.json());
  const [W, thai] = await Promise.all([load("world.json"), TH ? load("names_th.json") : null, new Promise((r) => ready(r))]);
  let byCountry = null, ties = null; // loaded the first time a country or a subject is opened

  const M = W.meta, ORDER = M.order, at = Object.fromEntries(ORDER.map((k, i) => [k, i]));
  const HOME = { scielo: "BR", jpps: "NG", sinta: "ID", tci: "TH" };
  const intl = (type, style) => { try { return new Intl.DisplayNames([TH ? "th" : "en"], { type, style }); } catch (e) { return { of: (c) => c }; } };
  const regions = intl("region", TH ? "short" : "long"), tongues = intl("language", "long");
  // On the Thai page every name is Thai, and the English one stays searchable.
  if (TH) {
    W.countries.forEach((d) => { d.en = d.name; d.name = thai.countries[d.id] || regions.of(d.id); });
    W.subjects.forEach((d) => { d.en = d.name; d.name = thai.subjects[d.id]; d.fieldEn = d.field; d.field = thai.fields[d.field]; });
  }
  const country = new Map(W.countries.map((d) => [d.id, d])), subject = new Map(W.subjects.map((d) => [d.id, d]));
  const cName = (c) => (country.has(c) ? country.get(c).name : regions.of(c));
  const the = (n) => (/^(United|Netherlands|Philippines|Bahamas|Maldives|Gambia|Comoros|Seychelles)/.test(n) ? "the " + n : n);
  const bare = (c) => { try { return tongues.of(c) || c; } catch (e) { return c; } }, lName = (c) => (TH ? "ภาษา" : "") + bare(c);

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
  const LIST = Object.fromEntries(ORDER.map((k) => [k, { name: T.list[k][0], what: k === "core" ? T.list[k][1](pct(M.english.core, M.total.core[0])) : T.list[k][1] }]));
  const big = (n) => (n >= 1e6 ? T.million((n / 1e6).toFixed(1)) : fmtInt(n));
  const short = (n) => (TH ? (n >= 1e6 ? big(n) : fmtInt(n)) : n >= 9.995e5 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n));

  // A row is [articles, high-income, China, other low and middle income, unclassified, no country].
  // Articles without a country take their true share; the rest is split by country counts.
  function split(row) {
    const [n, hi, cn, lm, un, no] = row, known = hi + cn + lm + un;
    if (!n) return { hi: 0, cn: 0, lm: 0, un: 0, no: 0 };
    const u = no / n, k = known ? (1 - u) / known : 0;
    return { hi: hi * k, cn: cn * k, lm: lm * k, un: un * k, no: known ? u : 1 };
  }
  const bar = (row, scale = 1, inner) => {
    const s = split(row);
    return `<span class="bar" aria-hidden="true">${["hi", "cn", "lm", "un", "no"].map((g) => {
      const w = 100 * s[g] * scale;
      return w >= .005 ? `<i class="seg-${g}" style="width:${w.toFixed(2)}%">${inner ? inner(s[g]) : ""}</i>` : "";
    }).join("")}</span>`;
  };
  const splitText = (row) => { const s = split(row); return T.split(pct(s.hi, 1), pct(s.cn, 1), pct(s.lm, 1), pct(s.no, 1)); };
  const one = (g, v, w = 100) => `<span class="bar" aria-hidden="true"><i class="seg-${g}" style="width:${Math.min(100, w * v).toFixed(2)}%"></i></span>`;

  const params = new URLSearchParams(location.search);
  let judge = ORDER.includes(params.get("list")) ? params.get("list") : "all";
  let opened = null;
  function remember(push) {
    const p = new URLSearchParams();
    if (judge !== "all") p.set("list", judge);
    if ($("sub-sort").value !== "field") p.set("order", $("sub-sort").value);
    if (opened) p.set("open", opened);
    const deep = opened ? (history.state && history.state.panel) || 0 : 0;
    try { history[push ? "pushState" : "replaceState"]({ panel: deep + (push ? 1 : 0) }, "", p.size ? "?" + p : location.pathname); } catch (e) { /* file:// */ }
  }

  // -------------------------------------------------------------- the lists
  const share = (k, c) => pct(country.get(c).n[at[k]], country.get(c).n[0]);
  const owner = (c) => { if (TH) return cName(c); const n = the(country.get(c).name); return n + (/s$/.test(n) ? "'" : "'s"); };
  const what = (k) => (HOME[k] ? T.home(LIST[k].what, share(k, HOME[k]), owner(HOME[k])) : LIST[k].what);
  $("t-total").textContent = big(M.total.all[0]).trim();
  $("t-core").textContent = share("core", "ID"); $("t-sinta").textContent = share("sinta", "ID");
  $("judges").insertAdjacentHTML("beforeend", ORDER.map((k) => `<label class="judge"><input type="radio" name="judge" value="${k}"${k === judge ? " checked" : ""}><b>${LIST[k].name}</b><span class="pc">${pct(M.total[k][0], M.total.all[0])}</span><small>${what(k)}</small></label>`).join(""));
  $("judge-what").textContent = what(judge);
  $("sub-list").innerHTML = ORDER.map((k) => `<option value="${k}">${LIST[k].name}</option>`).join("");
  const key = (out) => ["hi", "cn", "lm"].map((g) => `<span class="legend-item"><span class="sq seg-${g}"></span>${T.group[g]}</span>`).join("")
    + `<span class="legend-item"><span class="sq no"></span>${T.none}</span>${out ? `<span class="legend-item"><span class="sq seg-un"></span>${T.unclassed}</span><span class="legend-item"><span class="sq out"></span>${out}</span>` : ""}`;
  $("legend").innerHTML = key(T.out);
  $("legend-2").innerHTML = key("") + `<span class="legend-item"><span class="sq out"></span>${T.out}</span>`;

  // Countries named in the sentence above the map; their circles carry a name even when it does not fit inside.
  // Two worldwide lists are read against the five countries that publish most, so nobody picks the examples.
  const FIVE = W.countries.slice(0, 5).map((d) => d.id);
  const NAMED = { all: ["NG", "ZA", "TH"], core: FIVE, doaj: FIVE, scielo: ["BR", "MX", "ZA", "US"], jpps: ["NG", "ET", "ZA", "BD", "US"], sinta: ["ID", "MY", "TH", "US"], tci: ["TH", "ID", "US"] };
  const ALWAYS = ["US", "BR", "TH", "ID", "NG", "ZA", "AU"], named = (id) => ALWAYS.includes(id) || NAMED[judge].includes(id);
  function says() {
    const t = M.total[judge], a = M.total.all;
    if (judge === "all") return T.saysAll(big(a[5]), pct(a[5], a[0]));
    const who = NAMED[judge]
      .map((c) => country.get(c)).sort((x, y) => y.n[at[judge]] / y.n[0] - x.n[at[judge]] / x.n[0])
      .map((c) => T.sayOne(owner(c.id), pct(c.n[at[judge]], c.n[0])));
    return T.says(judge, LIST[judge].name, pct(t[0], a[0]), who, NAMED[judge] === FIVE);
  }

  // ------------------------------------------------------------ the circles
  // Positions start from the country's place on an equal-area map and are pushed apart until none overlap.
  const NOWHERE = { id: "NONE", name: T.none, g: "no", n: ORDER.map((k) => M.total[k][5]) };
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
  const tip = (d) => ttTitle(esc(d.name)) + ttRow(T.articles, fmtInt(d.n[0]))
    + (judge === "all" ? "" : ttRow(T.keptTip, `${fmtInt(d.n[at[judge]])} (${pct(d.n[at[judge]], d.n[0])})`));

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
      const g = d3.select(this), name = (TH ? { US: "สหรัฐฯ", GB: "สหราชอาณาจักร", TR: "ทูร์เคีย" } : { US: narrow ? "US" : "United States", GB: "UK", KR: "S. Korea" })[n.d.id] || n.d.name;
      if (n.d.g === "no") {
        T.noneLines.forEach((t, i) => g.append("text").attr("y", i * 15 - 8).style("font-size", narrow ? "12px" : "14px").text(t));
        g.append("text").attr("class", "sub").attr("y", 25).style("font-size", narrow ? "11px" : "13px").text(TH ? big(n.d.n[0]) : short(n.d.n[0]));
      } else {
        const size = n.r > 40 ? 14 : 11.5;
        // Thai vowel and tone marks take no width of their own.
        const wide = TH ? name.replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e\u200b]/g, "").length * .5 : name.length * .54;
        if (n.r * 2.2 > wide * size && n.r > 11) g.append("text").attr("y", size * .35).style("font-size", size + "px").text(name);
        else if (ALWAYS.includes(n.d.id) || Object.values(NAMED).flat().includes(n.d.id)) g.append("text").attr("class", "called").attr("y", n.r > 17 ? 4 : n.r + 11).style("font-size", "11.5px").text(name);
      }
    });
    pen.on("pointermove", (evt, n) => { if (evt.pointerType === "mouse") showTooltip(tip(n.d), evt); })
      .on("pointerleave", hideTooltip)
      .on("focus", function (evt, n) { if (this.matches(":focus-visible")) showTooltipAt(tip(n.d), this); }).on("blur", hideTooltip)
      .on("click", (evt, n) => { hideTooltip(); open(evt.target.tagName === "text" || !evt.detail ? n.d.id : nearest(evt, n)); })
      .on("keydown", (evt, n) => { if (evt.key === "Enter" || evt.key === " ") { evt.preventDefault(); hideTooltip(); open(n.d.id); } });
    nameCircles();
  }
  function nearest(evt, n) {
    const [x, y] = d3.pointer(evt, $("circles")), far = (m) => Math.hypot(m.x - x, m.y - y) / (m.r + 4);
    return nodes.reduce((a, b) => (far(b) < far(a) ? b : a), n).d.id;
  }
  function nameCircles() {
    pen.select("text.called").style("display", (n) => (named(n.d.id) ? null : "none"));
    pen.filter((n) => named(n.d.id)).raise();
    $("circles").classList.toggle("listed", judge !== "all");
    // Where two names would touch, the country named in the sentence wins, then the larger circle.
    const taken = [];
    pen.nodes().map((el) => ({ el, n: el.__data__ })).filter((o) => o.el.querySelector("text") && o.el.querySelector("text").style.display !== "none")
      .sort((a, b) => (b.n.d.g === "no") - (a.n.d.g === "no") || named(b.n.d.id) - named(a.n.d.id) || b.n.r - a.n.r)
      .forEach(({ el, n }) => el.querySelectorAll("text").forEach((s) => {
        s.style.visibility = "";
        const b = s.getBBox(), q = { l: n.x + b.x, r: n.x + b.x + b.width, t: n.y + b.y + 2, b: n.y + b.y + b.height - 2 };
        if (n.d.g !== "no" && taken.some((o) => q.l < o.r && o.l < q.r && q.t < o.b && o.t < q.b)) s.style.visibility = "hidden"; else taken.push(q);
      }));
    pen.attr("aria-label", (n) => T.circle(n.d.name, fmtInt(n.d.n[0])) + (judge === "all" ? "" : ", " + T.keptBy(pct(n.d.n[at[judge]], n.d.n[0]), LIST[judge].name)));
  }

  // ----------------------------------------------------- side by side, tables
  const drawLists = () => { $("lists").innerHTML = `<div class="lrow head" aria-hidden="true"><span>${T.head[0]}</span><span class="num">${T.head[1]}</span><span>${T.head[2]}</span><span class="num">${T.head[3]}</span></div><p class="on-phone lrow-cap">${T.head[2]}</p>`
    + ORDER.map((k) => { const t = M.total[k]; return `<div class="lrow"><b>${LIST[k].name}${tag(k)}</b><span class="num">${short(t[0])}</span>${bar(t, 1, (v) => (v >= (isNarrow() ? .115 : .055) ? `<span>${pct(v, 1)}</span>` : ""))}<span class="vh">${splitText(t)}</span><span class="num en"><span class="lab">${T.head[3]}: </span>${pct(M.english[k], t[0])}</span></div>`; }).join("")
    + `<div class="legend">${key("")}</div><p class="fig-note">${T.unit}</p>`; };

  const tag = (k) => (T.tag[k] ? ` <small>${T.tag[k]}</small>` : "");
  // On a phone the table shows one list at a time: the chosen one.
  const chosenColumn = () => $("country-table").querySelectorAll("[data-k]").forEach((c) => c.classList.toggle("on", c.dataset.k === (judge === "all" ? "core" : judge)));
  $("country-table").addEventListener("click", (evt) => { const b = evt.target.closest("[data-open]"); if (b) open(b.dataset.open); });
  $("country-table").addEventListener("toggle", function () {
    const host = this.querySelector(".w-scroll");
    if (!this.open || host.firstChild) return;
    host.innerHTML = `<table><thead><tr><th scope="col">${T.country}</th><th scope="col">${T.head[1]}</th>${ORDER.slice(1).map((k) => `<th scope="col" data-k="${k}">${LIST[k].name}${tag(k)}</th>`).join("")}</tr></thead><tbody>${W.countries.map((d) =>
      `<tr><th scope="row"><button type="button" data-open="${d.id}">${esc(d.name)}</button></th><td>${fmtInt(d.n[0])}</td>${d.n.slice(1).map((v, i) => `<td data-k="${ORDER[i + 1]}">${pct(v, d.n[0])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    chosenColumn();
  });

  // ------------------------------------------------------ who writes about whom
  // who: [articles naming a place of the group, those with an author there], for high-income, China and other
  // low- and middle-income countries, then the last two inside the Leiden list. Too few articles give no share.
  const MANY = 300, FEW = 100, local = ([named, there]) => [there, named];
  const add = (list, i) => [0, 1].map((j) => d3.sum(list, (s) => s.who[i][j]));
  // Both shares side by side need the same mix of subjects: the Leiden list holds fewer articles in the social sciences,
  // where local authors are rarer, so its overall share looks as high as everyone's. Hence one pair of bars per area.
  const DOMAINS = ["Social Sciences", "Physical Sciences", "Life Sciences", "Health Sciences"].map((d) => { const v = W.subjects.filter((s) => s.domain === d); return [d, add(v, 2), add(v, 4)]; });
  const everyone = add(W.subjects, 2), [, soc, socCore] = DOMAINS[0];
  $("about-say").textContent = T.aboutSay(big(everyone[0]), pct(...local(everyone)));
  $("about-areas").innerHTML = DOMAINS.map(([d, a, c]) => `<p class="ab-name">${T.domains[d]}</p>`
    + [[LIST.all.name, a, "lm"], [LIST.core.name, c, "any"]].map(([n, v, g]) => `<div class="drow"><span>${n}</span>${one(g, v[1] / v[0])}<span>${pct(...local(v))}<small>${short(v[0])}</small></span></div>`).join("")).join("")
    + `<p class="fig-note">${T.areaNote(pct(...local(soc)), pct(...local(socCore)))}</p>`;
  const NAMED_MOST = 1000, low = W.countries.filter((d) => d.g === "lm" && d.ab && d.ab[0] >= NAMED_MOST).sort((a, b) => a.ab[1] / a.ab[0] - b.ab[1] / b.ab[0]);
  const top5 = low.slice().sort((a, b) => b.ab[0] - a.ab[0]).slice(0, 5);
  $("about-least").innerHTML = low.slice(0, 11).map((d) => `<div class="drow"><button type="button" data-c="${d.id}">${esc(d.name)}</button>${one("lm", d.ab[1] / d.ab[0])}<span>${pct(...local(d.ab))}<small>${fmtInt(d.ab[0])}</small></span></div>`).join("")
    + `<p class="fig-note">${T.leastNote(low.filter((d) => d.ab[1] < .5 * d.ab[0]).length, low.length, top5.map((d) => d.name), pct(d3.sum(top5, (d) => d.ab[0]), everyone[0]))}</p>`;
  $("about-least").addEventListener("click", (evt) => { const b = evt.target.closest("[data-c]"); if (b) open(b.dataset.c); });
  const order = (v) => { sort.value = v; subjects(); remember(); $("subjects").scrollIntoView(); };
  $("about-order").addEventListener("click", () => order("about"));

  // ---------------------------------------------------------- who leads: articles that high-income countries write with
  // low- and middle-income ones (China apart), from a random sample. s.lead: [first authors, only there, in both groups,
  // the same three for last authors, share of all authors who work there, articles used, joint articles], "abc" or null.
  const led = (s) => Array.isArray(s.lead), firstThere = (s) => (s.lead[1] + s.lead[2]) / s.lead[0], lastThere = (s) => (s.lead[4] + s.lead[5]) / s.lead[3];
  const LEADS = W.meta.lead, of100 = (x) => pct(x, 1);
  $("lead-say").textContent = T.leadSay(...LEADS.areas.ALL.map(of100));
  $("lead-areas").innerHTML = DOMAINS.map(([d]) => { const [every, first, last] = LEADS.areas[d];
    return `<p class="ab-name">${T.domains[d]}</p>` + [[T.first, first], [T.every, every], [T.last, last]].map(([n, v], i) => `<div class="drow"><span>${n}</span>${one(i === 1 ? "any" : "lm", v)}<span>${of100(v)}</span></div>`).join(""); }).join("")
    + `<p class="fig-note">${T.leadAreaNote}</p>`;
  $("lead-least").innerHTML = W.subjects.filter((s) => led(s) && s.lead[7] >= MANY).sort((a, b) => lastThere(a) - lastThere(b)).slice(0, 12).map((s) => `<div class="drow"><button type="button" data-c="${s.id}">${esc(s.name)}</button>${one("lm", lastThere(s))}<span>${of100(lastThere(s))}<small>${of100(firstThere(s))}</small></span></div>`).join("")
    + `<p class="fig-note">${T.leadLeastNote(MANY)}</p>`;
  $("lead-least").addEventListener("click", (evt) => { const b = evt.target.closest("[data-c]"); if (b) open(b.dataset.c); });
  $("lead-order").addEventListener("click", () => order("lead"));

  // ---------------------------------------------------------- the 250 subjects
  const q = $("sub-filter"), sort = $("sub-sort");
  if (["no", "kept", "about", "lead"].includes(params.get("order"))) sort.value = params.get("order");
  function subjects() {
    const j = at[judge], text = q.value.trim().toLowerCase();
    $("sub-list").value = judge;
    if (judge === "all" && sort.value === "kept") sort.value = "field";
    const kept = (s) => s.n[j][0] / s.n[0][0], no = (s) => s.n[0][5] / s.n[0][0];
    // Two orders show one share per subject instead of the split by income group: [subjects shown, share, its words].
    const about = { about: [(s) => s.who[2][0] >= MANY, (s) => s.who[2][1] / s.who[2][0], T.aboutRow, T.rightAbout(MANY)],
      lead: [(s) => led(s) && s.lead[7] >= MANY, lastThere, T.leadRow, T.rightLead(MANY)] }[sort.value];
    const list = W.subjects.filter((s) => (!about || about[0](s)) && (!text || [s.name, s.field, s.en || "", s.fieldEn || ""].some((x) => x.toLowerCase().includes(text))));
    const value = (s) => (about ? of100(about[1](s)) : sort.value === "no" ? pct(s.n[0][5], s.n[0][0]) : judge === "all" ? short(s.n[0][0]) : pct(s.n[j][0], s.n[0][0]));
    const say = (s) => (about ? about[2](of100(about[1](s))) : judge === "all" ? `${T.nArticles(fmtInt(s.n[0][0]))}, ${splitText(s.n[0])}` : T.keptBy(pct(s.n[j][0], s.n[0][0]), LIST[judge].name));
    const row = (s) => `<button type="button" class="srow" data-s="${s.id}"><span>${esc(s.name)}</span>${about ? one("lm", about[1](s)) : sort.value === "no" ? bar(s.n[0]) : bar(s.n[j], kept(s))}<span class="v" aria-hidden="true">${value(s)}</span><span class="vh">${say(s)}</span></button>`;
    let html;
    const wasOpen = new Set(Array.from($("index").querySelectorAll("details[open] h3"), (h) => h.textContent));
    if (sort.value === "field") {
      const by = d3.rollups(list, (v) => v.sort((a, b) => b.n[0][0] - a.n[0][0]), (s) => s.field).sort((a, b) => d3.sum(b[1], (s) => s.n[0][0]) - d3.sum(a[1], (s) => s.n[0][0]));
      html = by.map(([f, v]) => (isNarrow()
        ? `<details class="grp"${text ? " open" : ""}><summary><h3>${esc(f)}</h3><span>${v.length}</span></summary>${v.map(row).join("")}</details>`
        : `<div class="grp"><h3>${esc(f)}</h3>${v.map(row).join("")}</div>`)).join("");
    } else html = list.sort((a, b) => (about ? about[1](a) - about[1](b) : sort.value === "no" ? no(b) - no(a) : kept(a) - kept(b))).map(row).join("");
    $("legend-2").hidden = $("sub-list").disabled = !!about;
    $("index").classList.toggle("counts", judge === "all" && sort.value !== "no" && !about);
    $("index").innerHTML = html;
    if (!text) $("index").querySelectorAll("details").forEach((d) => { if (wasOpen.has(d.querySelector("h3").textContent) && wasOpen.size < 26) d.open = true; });
    $("index-empty").hidden = list.length > 0; $("sub-all").hidden = !text;
    $("index-key").textContent = (list.length < W.subjects.length ? T.some(list.length, W.subjects.length) : "") + T.right
      + (about ? about[3] : sort.value === "no" ? T.rightNo : judge === "all" ? T.rightAll : T.rightKept(judge, LIST[judge].name));
  }
  $("sub-all").addEventListener("click", () => { q.value = ""; subjects(); q.focus(); });
  q.addEventListener("input", subjects); sort.addEventListener("change", () => { if (sort.value === "kept" && judge === "all") set("core"); else { subjects(); remember(); } });
  $("index").addEventListener("click", (evt) => { const b = evt.target.closest("[data-s]"); if (b) open(b.dataset.s); });
  $("index").addEventListener("pointermove", (evt) => {
    const b = evt.pointerType === "mouse" && evt.target.closest("[data-s]");
    if (!b) return hideTooltip();
    const s = subject.get(b.dataset.s), x = split(s.n[0]);
    showTooltip(ttTitle(esc(s.name)) + ttRow(T.tip[0], fmtInt(s.n[0][0])) + ["hi", "cn", "lm", "no"].map((g, i) => ttRow(T.tip[i + 1], pct(x[g], 1))).join("")
      + (judge === "all" ? "" : `<div class="tt-line">${T.keptBy(pct(s.n[at[judge]][0], s.n[0][0]), LIST[judge].name)}</div>`), evt);
  });
  $("index").addEventListener("pointerleave", hideTooltip);

  // ------------------------------------------------------------- absence
  const L = M.languages;
  $("miss-1").textContent = T.miss1(big(M.total.all[5]));
  $("lang-chart").innerHTML = `<p class="cap">${T.langNote}</p>` + L.slice(0, 12).slice().sort((a, b) => b[2] / b[1] - a[2] / a[1]).map(([c, n, u]) => `<div class="lg"><span>${lName(c)}</span>${one("no", u / n)}<span>${pct(u, n)}</span></div>`).join("");
  // Articles per year in eight languages: where the index itself stops seeing them.
  const Y = M.years, inYear = (l, y) => Y.articles[l][y - Y.first];
  $("miss-2").textContent = T.lost(...[["zh", 2011], ["zh", 2017], ["ja", 2015], ["ja", 2022]].map(([l, y]) => fmtInt(inYear(l, y))));
  $("year-chart").innerHTML = `<div class="yr head" aria-hidden="true"><span></span><span>${T.lostHead}</span><span>2015</span><span>2025</span></div>` + ["en", "id", "th", "es", "fr", "zh", "ja", "ko"].map((l) => {
    const v = Y.articles[l], top = Math.max(...v), a = inYear(l, 2015), b = inYear(l, 2025);
    return `<div class="yr"><span aria-hidden="true">${lName(l)}</span><span class="cols" aria-hidden="true">${v.map((n, i) => `<i style="height:${Math.max(3, 100 * n / top).toFixed(1)}%"${Y.first + i < 2015 ? ' class="before"' : ""}></i>${Y.first + i === 2014 ? "<b></b>" : ""}`).join("")}</span><span aria-hidden="true">${short(a)}</span><span aria-hidden="true">${short(b)}</span><span class="vh">${T.lostRow(bare(l), fmtInt(a), fmtInt(b))}</span></div>`;
  }).join("") + `<p class="fig-note">${T.lostNote}</p>`;

  // -------------------------------------------------------------- the drawer
  const drawer = $("drawer");
  const listRows = (n, g) => ORDER.slice(1).map((k) => `<div class="drow lists${k === judge ? " is-on" : ""}"><span>${LIST[k].name}${tag(k)}</span>${one(g, n[at[k]] / n[0])}<span>${pct(n[at[k]], n[0])}<small>${fmtInt(n[at[k]])}</small></span></div>`).join("");
  // Whose articles a list keeps: the chosen list, or the Leiden one when none is chosen.
  function whose(s) {
    const k = judge === "all" ? "core" : judge, a = s.n[0], b = s.n[at[k]];
    const rows = [["hi", 1], ["cn", 2], ["lm", 3], ["no", 5]].filter(([, i]) => a[i] >= FEW);
    return `<h3>${T.whose(LIST[k].name)}</h3>${rows.map(([g, i]) => `<div class="drow"><span>${g === "no" ? T.none : T.group[g]}</span>${one(g, b[i] / a[i])}<span>${pct(b[i], a[i])}</span></div>`).join("")}<p class="fig-note">${T.whoseNote}</p>`;
  }
  function aboutSubject(s) {
    const [, , all, , core] = s.who, head = `<h3>${T.about}</h3>`;
    if (all[0] < FEW) return `${head}<p>${T.aboutFew(fmtInt(all[0]))}</p><p class="fig-note">${T.aboutLimit}</p>`;
    return `${head}<p>${T.aboutSubj(fmtInt(all[0]), pct(...local(all)), core[0] >= FEW ? pct(...local(core)) : null)}</p>
      ${s.about.map(([c, n, l]) => `<div class="drow"><button type="button" data-open="${c}">${esc(cName(c))}</button>${one("lm", l / n)}<span>${pct(l, n)}<small>${fmtInt(n)}</small></span></div>`).join("")}
      <p class="fig-note">${s.about.length ? T.aboutSubjNote + " " : ""}${T.aboutLimit}</p>`;
  }
  // Between countries: only high-income ones, high-income with others, or no high-income country at all.
  const KIND = { hi: "seg-hi", mixed: "seg-any", lm: "seg-lm" };
  const rich = (c) => (country.get(c) || {}).g === "hi", kind = (a, b) => (rich(a) && rich(b) ? "hi" : rich(a) || rich(b) ? "mixed" : "lm");
  function together(s) {
    const [all, hi, both, none, lm, lmHi] = s.mix, known = s.n[0][0] - s.n[0][5], head = `<h3>${T.together}</h3>`;
    if (all < FEW) return `${head}<p>${T.mixFew(fmtInt(all))}</p>`;
    return `${head}<p>${T.mixSay(pct(all, known), lm >= FEW ? pct(lmHi, lm) : null)}</p>
      <span class="bar" aria-hidden="true">${[["hi", hi], ["mixed", both], ["lm", none]].map(([k, v]) => `<i class="${KIND[k]}" style="width:${(100 * v / all).toFixed(2)}%"></i>`).join("")}</span>
      <div class="legend">${[["hi", hi], ["mixed", both], ["lm", none]].map(([k, v], i) => `<span class="legend-item"><span class="sq ${KIND[k]}"></span>${T.kinds[i]} ${pct(v, all)}</span>`).join("")}</div>
      <div id="net"></div>`;
  }
  // Who stands first and last on the articles that both income groups write together.
  function leading(s) {
    const head = `<h3>${T.lead}</h3>`;
    if (s.lead === "abc") return `${head}<p>${T.leadAbc}</p>`;
    if (!led(s)) return s.mix[5] ? `${head}<p>${T.leadFew}</p>` : "";
    const [n1, only1, both1, n2, only2, both2, every, used, joint] = s.lead, margin = 98 * Math.sqrt(1 / used - 1 / joint);
    const row = (name, n, only, both) => `<div class="drow"><span>${name}</span><span class="bar" aria-hidden="true">${[["lm", only], ["mixed", both], ["hi", n - only - both]].map(([k, v]) => `<i class="${KIND[k]}" style="width:${(100 * v / n).toFixed(2)}%"></i>`).join("")}</span><span>${pct(only + both, n)}</span></div>`;
    return `${head}<p>${T.leadSubj(pct(only1 + both1, n1), pct(only2 + both2, n2), of100(every))}</p>${row(T.first, n1, only1, both1)}${row(T.last, n2, only2, both2)}
      <div class="legend">${["lm", "mixed", "hi"].map((k, i) => `<span class="legend-item"><span class="sq ${KIND[k]}"></span>${T.leadKinds[i]}</span>`).join("")}</div>
      <p class="fig-note">${T.leadNote(fmtInt(used), fmtInt(joint), Math.ceil(margin), s.domain)}</p>`;
  }
  // Countries on a circle, one line per pair that writes together. The same ties are listed under the drawing.
  async function network(s) {
    ties = ties || await load("ties.json").catch(() => ({}));
    const host = $("net"), rows = (ties[s.id] || []).filter((t) => t[2] >= 5);
    if (!host || opened !== s.id || rows.length < 6) return;
    const sum = new Map(); rows.forEach(([a, b, n]) => { sum.set(a, (sum.get(a) || 0) + n); sum.set(b, (sum.get(b) || 0) + n); });
    const g = (c) => (country.get(c) || { g: "un" }).g, rank = { hi: 0, un: 1, cn: 2, lm: 3 };
    const ids = Array.from(sum.keys()).sort((a, b) => rank[g(a)] - rank[g(b)] || sum.get(b) - sum.get(a));
    const w = Math.round(host.getBoundingClientRect().width), room = w < 380 ? 78 : 96, R = w / 2 - room, top = rows[0][2];
    const spot = new Map(ids.map((c, i) => { const t = 2 * Math.PI * i / ids.length - Math.PI / 2; return [c, { t, x: R * Math.cos(t), y: R * Math.sin(t) }]; }));
    const label = (c) => { const n = TH && c === "GB" ? "สหราชอาณาจักร" : cName(c); return n.length > 17 ? n.slice(0, 15).trim() + "…" : n; };
    host.innerHTML = `<svg viewBox="${-w / 2} ${-w / 2} ${w} ${w}" width="${w}" height="${w}" role="img" aria-label="${esc(T.netLabel(s.name))}"></svg>
      <div id="net-who" aria-live="polite"><p class="fig-note">${T.netPick}</p></div>
      <p class="fig-note">${T.netNote(rows.length, ids.length)}</p>
      <details class="w-table"${w < 380 ? " open" : ""}><summary>${T.netList(w < 380 ? 10 : 15)}</summary>${rows.slice(0, w < 380 ? 10 : 15).map(([a, b, n]) => `<div class="drow"><span>${esc(T.pair(cName(a), cName(b)))}</span>${`<span class="bar" aria-hidden="true"><i class="${KIND[kind(a, b)]}" style="width:${(100 * n / top).toFixed(1)}%"></i></span>`}<span>${fmtInt(n)}</span></div>`).join("")}</details>`;
    const svg = d3.select(host).select("svg");
    const lines = svg.append("g").attr("fill", "none").selectAll("path").data(rows.slice().reverse()).join("path").attr("class", ([a, b]) => "tie " + kind(a, b))
      .attr("d", ([a, b]) => { const p = spot.get(a), q = spot.get(b); return `M${p.x},${p.y}Q${(p.x + q.x) * .16},${(p.y + q.y) * .16} ${q.x},${q.y}`; })
      .style("stroke-width", (t) => Math.max(.7, 9 * Math.sqrt(t[2] / top)).toFixed(2) + "px");
    const dots = svg.append("g").selectAll("g").data(ids).join("g").attr("class", "spot").attr("transform", (c) => `translate(${spot.get(c).x.toFixed(1)},${spot.get(c).y.toFixed(1)})`);
    dots.append("circle").attr("r", 13).style("fill", "transparent");
    dots.append("circle").attr("r", 5).attr("class", (c) => "dot-" + g(c));
    dots.append("text").attr("dy", ".35em").text(label).attr("transform", (c) => { const d = spot.get(c).t * 180 / Math.PI, left = Math.cos(spot.get(c).t) < -.001; return `rotate(${left ? d + 180 : d}) translate(${left ? -10 : 10},0)`; })
      .style("text-anchor", (c) => (Math.cos(spot.get(c).t) < -.001 ? "end" : "start"));
    const near = (c) => rows.filter((t) => t[0] === c || t[1] === c).slice(0, 5).map(([a, b, n]) => [a === c ? b : a, n]);
    let picked = null;
    const only = (c) => { lines.classed("off", (t) => c && t[0] !== c && t[1] !== c); dots.classed("on", (x) => x === c); };
    // Pointing shows a country's ties; a click or a tap keeps them, with the numbers under the drawing.
    dots.on("pointerenter", (evt, c) => { if (evt.pointerType === "mouse") only(c); }).on("pointerleave", () => only(picked))
      .on("click", (evt, c) => {
        picked = picked === c ? null : c; only(picked);
        $("net-who").innerHTML = !picked ? `<p class="fig-note">${T.netPick}</p>` : `<p class="cap">${T.netWho(cName(c))}</p>${near(c).map(([x, n]) => `<div class="drow"><span>${esc(cName(x))}</span><span class="bar" aria-hidden="true"><i class="${KIND[kind(c, x)]}" style="width:${(100 * n / near(c)[0][1]).toFixed(1)}%"></i></span><span>${fmtInt(n)}</span></div>`).join("")}`;
      });
  }
  function subjectPage(s) {
    const t = s.n[0], max = s.top.length ? s.top[0][1] : 1;
    return `<h2 id="d-title" tabindex="-1">${esc(s.name)}</h2><p class="d-sub">${esc(s.field)}${TH ? `<br><span lang="en">${esc(s.en)}</span>` : ""}</p>
      <p class="d-big">${T.subjBig(fmtInt(t[0]), pct(t[5], t[0]))}</p>${bar(t)}
      <div class="legend">${key("")}</div><p class="fig-note">${T.unit}</p>
      ${t[5] >= .4 * t[0] ? `<p class="d-warn">${T.much(pct(t[5], t[0]))}</p>` : ""}
      <h3>${T.where}</h3>${s.top.slice(0, 6).map(([c, v]) => `<div class="drow"><button type="button" data-open="${c}">${esc(cName(c))}</button>${one((country.get(c) || { g: "un" }).g, v / max)}<span>${short(v)}</span></div>`).join("")}
      <p class="fig-note">${T.topNote}</p>
      ${whose(s)}${aboutSubject(s)}${together(s)}${leading(s)}
      <h3>${T.keeps}</h3>${listRows(s.n.map((r) => r[0]), "any")}
      <h3>${T.langs}</h3>${s.lang.filter(([c]) => c !== "unknown").map(([c, v]) => `<div class="drow"><span>${lName(c)}</span>${one("any", v / t[0])}<span>${pct(v, t[0])}</span></div>`).join("")}
      <p class="d-flag">${T.flag}</p>`;
  }
  // The language a country mostly writes in, other than English: its articles without a country may be from there.
  const TONGUE = { zh: "CN", ja: "JP", ko: "KR", de: "DE AT", it: "IT", ru: "RU BY", fr: "FR", pt: "BR PT AO MZ", id: "ID", th: "TH", tr: "TR", uk: "UA", pl: "PL", fa: "IR", vi: "VN", nl: "NL", hu: "HU", el: "GR", sv: "SE", no: "NO", da: "DK", fi: "FI", cs: "CZ", hr: "HR",
    lt: "LT", ro: "RO MD", sr: "RS", sl: "SI", bg: "BG", ms: "MY", kk: "KZ", az: "AZ", uz: "UZ", sk: "SK", et: "EE", ka: "GE", hy: "AM", is: "IS", lv: "LV", mk: "MK", mn: "MN", ne: "NP", sq: "AL", tg: "TJ",
    es: "ES MX AR CO CL PE CU EC VE UY BO CR PY GT HN NI SV PA DO", ar: "SA EG IQ DZ MA TN JO LY SD SY YE LB PS KW QA OM BH AE" };
  const FELL = { zh: 2011, ja: 2015, ko: 2015 }; // languages the index has mostly stopped holding, and a year before that
  function unsure(d) {
    const l = Object.keys(TONGUE).find((k) => TONGUE[k].split(" ").includes(d.id)), row = l && L.find((x) => x[0] === l);
    if (!row || row[2] < .05 * d.n[0]) return `<p class="d-flag">${T.apartAny(big(NOWHERE.n[0]))}</p>`;
    return `<p class="d-warn">${T.apart(bare(l), fmtInt(row[2]))}${FELL[l] ? T.fell(bare(l), FELL[l], fmtInt(inYear(l, FELL[l])), Y.last, fmtInt(inYear(l, Y.last))) : ""}</p>`;
  }
  function aboutCountry(d) {
    const a = byCountry.about[d.id], head = `<h3>${T.aboutThis(d.name)}</h3>`;
    if (!a) return `${head}<p>${T.aboutNot}</p>`;
    if (a.all[0] < FEW) return `${head}<p>${T.aboutFewC(fmtInt(a.all[0]))}</p><p class="fig-note">${T.aboutLimit}</p>`;
    return `${head}<p>${T.aboutC(fmtInt(a.all[0]), pct(...local(a.all)), a.core[0] >= FEW ? pct(...local(a.core)) : null)}</p><p class="fig-note">${T.aboutLimit}</p>
      ${a.few.length > 2 ? `<p class="cap">${T.fewC}</p>${a.few.map(([i, n, l]) => `<div class="drow"><button type="button" data-open="${i}">${esc(subject.get(i).name)}</button>${one(d.g, l / n)}<span>${pct(l, n)}<small>${fmtInt(n)}</small></span></div>`).join("")}<p class="fig-note">${T.fewCNote}</p>` : ""}`;
  }
  function partnersOf(d) {
    const p = byCountry.partners[d.id], head = `<h3>${T.partners}</h3>`;
    if (!p || p[0] < FEW) return "";
    return `${head}<p>${T.partnersSay(pct(p[0], d.n[0]))}</p>${p[1].map(([c, n]) => `<div class="drow">${country.has(c) ? `<button type="button" data-open="${c}">${esc(cName(c))}</button>` : `<span>${esc(cName(c))}</span>`}${one((country.get(c) || { g: "un" }).g, n / p[0])}<span>${pct(n, p[0])}</span></div>`).join("")}<p class="fig-note">${T.partnersNote}</p>`;
  }
  async function countryPage(d) {
    if (d.g === "no") {
      const top = W.subjects.filter((s) => s.n[0][0] >= 50000).sort((a, b) => b.n[0][5] / b.n[0][0] - a.n[0][5] / a.n[0][0]).slice(0, 10);
      return `<h2 id="d-title" tabindex="-1">${T.none}</h2><p class="d-sub">${T.noneSub(fmtInt(d.n[0]))}</p>
        <p class="d-big">${T.noneBig}</p>
        <h3>${T.keeps}</h3>${listRows(d.n, "no")}
        <h3>${T.most}</h3>${top.map((s) => `<div class="drow"><button type="button" data-open="${s.id}">${esc(s.name)}</button>${one("no", s.n[0][5] / s.n[0][0])}<span>${pct(s.n[0][5], s.n[0][0])}</span></div>`).join("")}
        <p class="fig-note">${T.mostNote}</p>`;
    }
    byCountry = byCountry || await load("countries.json");
    const v = byCountry.n[d.id] || [], ids = byCountry.subjects, sum = d3.sum(v) || 1;
    const all = d3.sum(W.subjects, (s) => d3.sum(s.n[0].slice(1, 5)));
    const rows = ids.map((id, i) => { const s = subject.get(id); return { s, n: v[i] || 0, x: ((v[i] || 0) / sum) / (d3.sum(s.n[0].slice(1, 5)) / all) }; });
    const top = rows.slice().sort((a, b) => b.n - a.n).slice(0, 8).filter((r) => r.n), more = rows.filter((r) => r.n >= Math.max(100, .002 * sum)).sort((a, b) => b.x - a.x).slice(0, 6);
    return `<h2 id="d-title" tabindex="-1">${esc(d.name)}</h2><p class="d-sub">${T.one[d.g]}</p>
      <p class="d-big">${T.big(fmtInt(d.n[0]))}</p>${unsure(d)}
      <h3>${T.keeps}</h3>${listRows(d.n, d.g)}<p class="fig-note">${T.cover}</p>
      ${aboutCountry(d)}${partnersOf(d)}
      <h3>${T.largest}</h3>${top.map((r) => `<div class="drow"><button type="button" data-open="${r.s.id}">${esc(r.s.name)}</button>${one(d.g, r.n / top[0].n)}<span>${short(r.n)}</span></div>`).join("")}
      ${more.length ? `<h3>${T.more}</h3>${more.map((r) => `<div class="drow"><button type="button" data-open="${r.s.id}">${esc(r.s.name)}</button>${one(d.g, r.x / more[0].x)}<span>${r.x.toFixed(1)}×</span></div>`).join("")}
      <p class="fig-note">${T.moreNote}</p>` : ""}`;
  }
  async function open(id, fromHistory) {
    const s = subject.get(id), c = id === "NONE" ? NOWHERE : country.get(id);
    if (!s && !c) return;
    const html = s ? subjectPage(s) : await countryPage(c);
    $("d-body").innerHTML = html;
    const fresh = !drawer.open, same = opened === id;
    if (fresh) drawer.showModal();
    else $("d-title").focus();
    drawer.scrollTop = 0; opened = id;
    if (s) network(s);
    if (!fromHistory && !leaving) remember(!same);
  }
  drawer.addEventListener("click", (evt) => {
    const b = evt.target.closest("[data-open]");
    if (b) return void open(b.dataset.open);
    if (evt.target.closest(".d-close") || (evt.target === drawer && evt.clientX < drawer.getBoundingClientRect().left)) drawer.close();
  });
  // Every panel opened adds a step to the history, so Back returns to the one before, and closing takes all those steps away.
  // history.back() answers later, so a panel opened in between is written down when the answer comes.
  let leaving = false;
  drawer.addEventListener("close", () => {
    hideTooltip();
    if (!opened) return;
    opened = null;
    if (leaving) return;
    if (history.state && history.state.panel) { leaving = true; history.go(-history.state.panel); } else remember();
  });
  window.addEventListener("popstate", () => {
    if (leaving) { leaving = false; remember(!!opened); return; }
    const id = new URLSearchParams(location.search).get("open");
    if (id) open(id, true);
    else { opened = null; if (drawer.open) drawer.close(); remember(); }
  });

  $("lists-say").textContent = T.listsSay(pct(M.total.core[0], M.total.all[0]), pct(M.english.core, M.total.core[0]));

  // -------------------------------------------------------------- the search
  // A country or a subject opens its page; a whole field ("Nursing") filters the list of subjects.
  const names = [...W.countries, ...W.subjects].map((d) => ({ id: d.id, name: d.name, en: d.en }));
  names.push(...Array.from(new Map(W.subjects.map((s) => [s.field, s.fieldEn])), ([f, en]) => ({ field: f, name: f, en })));
  $("search-list").innerHTML = names.map((d) => `<option value="${esc(d.name)}">`).join("");
  const ALIAS = { usa: "US", us: "US", america: "US", uk: "GB", britain: "GB", "great britain": "GB", england: "GB", uae: "AE", korea: "KR", "s. korea": "KR", "viet nam": "VN", turkey: "TR", "ivory coast": "CI", burma: "MM", swaziland: "SZ", "czech republic": "CZ",
    holland: "NL", "cape verde": "CV", "east timor": "TL", drc: "CD", "democratic republic of the congo": "CD", macedonia: "MK", vatican: "VA", aotearoa: "NZ",
    อังกฤษ: "GB", ตุรกี: "TR", ทูร์เคีย: "TR", ยูเค: "GB", พม่า: "MM", ฮอลแลนด์: "NL", เขมร: "KH", ยูเออี: "AE", เช็ก: "CZ", เคปเวิร์ด: "CV", อเมริกา: "US", สหรัฐ: "US", สหรัฐฯ: "US", เกาหลี: "KR", นิติศาสตร์: "3308", ภาษาศาสตร์: "3310" };
  const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/\u0e4c/g, "").replace(/[’']/g, " ").replace(/\s+/g, " ").trim();
  Object.keys(ALIAS).forEach((k) => { ALIAS[plain(k)] = ALIAS[k]; });
  names.forEach((d) => { d.lows = [d.name, d.en].filter(Boolean).map(plain); });
  // One exact name opens at once. Anything else is offered as a short list, never guessed.
  function find(text) {
    const t = plain(text).replace(/^the /, "");
    if (!t) return [];
    const same = names.filter((d) => d.lows.includes(t) || (ALIAS[t] && d.id === ALIAS[t]));
    // "Congo" is one country's name and part of another's: offer both.
    const kin = same.length === 1 && country.has(same[0].id) ? names.filter((d) => d !== same[0] && country.has(d.id) && d.lows.some((n) => n.split(/[ -]/).includes(t))) : [];
    if (same.length === 1) return [...same, ...kin];
    const starts = names.filter((d) => d.lows.some((n) => n.startsWith(t))), inside = t.length < 3 ? [] : names.filter((d) => d.lows.some((n) => (" " + n).includes(" " + t) || (/[ก-๙]/.test(t) && n.includes(t))));
    return Array.from(new Set([...same, ...starts, ...inside]));
  }
  function go(d) {
    $("search-hits").innerHTML = "";
    if (d.id) return void open(d.id);
    q.value = d.name; subjects(); $("subjects").scrollIntoView();
  }
  let hits = [];
  $("search-form").addEventListener("submit", (evt) => {
    evt.preventDefault();
    const text = $("search").value.trim(); hits = find(text);
    const exact = hits.length === 1 && hits[0].id;
    $("search-msg").textContent = !text || exact ? "" : hits.length ? T.hits(hits.length) : T.notFound;
    $("search-hits").innerHTML = exact ? "" : hits.slice(0, 8).map((d, i) => `<li><button type="button" data-i="${i}">${esc(d.name)}${d.field ? ` <small>${T.wholeField(W.subjects.filter((s) => s.field === d.field).length)}</small>` : ""}</button></li>`).join("");
    if (exact) go(hits[0]);
  });
  $("search-hits").addEventListener("click", (evt) => { const b = evt.target.closest("button"); if (b) { $("search-msg").textContent = ""; go(hits[+b.dataset.i]); } });
  $("search").addEventListener("input", () => { $("search-msg").textContent = ""; $("search-hits").innerHTML = ""; });

  // ---------------------------------------------------------- the switch
  function set(k) {
    judge = k;
    document.querySelector(`#judges input[value="${k}"]`).checked = true;
    $("says").textContent = says(); $("judge-what").textContent = what(k);
    pen.select(".kept").attr("r", keptR); nameCircles(); chosenColumn();
    subjects(); remember();
  }
  $("judges").addEventListener("change", (evt) => set(evt.target.value));
  $("sub-list").addEventListener("change", (evt) => set(evt.target.value));

  const day = new Date(M.date + "T00:00:00").toLocaleDateString(T.date, { day: "numeric", month: "long", year: "numeric" });
  const onDay = (k) => (M.lists[k].version ? new Date(M.lists[k].version + "T00:00:00").toLocaleDateString(T.date, { day: "numeric", month: "long" }) : T.undated);
  $("how-lead").innerHTML = T.howLead(fmtInt(LEADS.used), fmtInt(LEADS.joint), LEADS.surname, "https://github.com/psitthirat/OpenKnowledgeAtlas/tree/main/archive/five-fields");
  $("how-lists").innerHTML = T.lists(Object.fromEntries(ORDER.slice(1).map((k) => [k, onDay(k)])));
  $("how-source").innerHTML = T.source(day, fmtInt(M.total.all[0]), pct(d3.sum(W.subjects, (s) => s.n[0][0]), M.total.all[0]), pct(M.in_journals, M.total.all[0]));

  // The link to the other language keeps the chosen list and the open panel.
  document.querySelectorAll("a.lang").forEach((a) => a.addEventListener("click", () => { a.href = a.getAttribute("href").split("?")[0] + location.search; }));
  if (TH) {
    const b = $("theme-toggle"), say = () => b.setAttribute("aria-label", document.documentElement.dataset.theme === "dark" ? "เปลี่ยนเป็นพื้นสว่าง" : "เปลี่ยนเป็นพื้นมืด");
    say(); b.addEventListener("click", () => setTimeout(say));
  }

  $("says").textContent = says();
  drawMap(); drawLists(); subjects();
  onResize(() => { drawMap(); drawLists(); subjects(); });
  $("earlier").hidden = location.hash !== "#earlier"; // where the old addresses of the five studies arrive
  const first = params.get("open");
  if (first) open(first, true);
})();
