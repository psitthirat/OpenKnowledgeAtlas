// Shared page parts used by app.js, authorship.js and hub_compare.js: colour
// tokens, the theme toggle, the section links, tooltips on marks, the line
// chart, "Show table" and the sortable country list.
// Load after d3 and tooltip.js, before the page scripts.
(function () {
  "use strict";

  const INCOME_ORDER = ["High income", "Upper middle income", "Lower middle income", "Low income"];
  const INCOME_VAR = {
    "High income": "--income-high", "Upper middle income": "--income-upper-mid",
    "Lower middle income": "--income-lower-mid", "Low income": "--income-low",
  };
  const tok = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const incomeColor = (group) => tok(INCOME_VAR[group] || "--muted");
  const shortIncome = (group) => group.replace(" income", "");

  const isNum = (n) => n !== null && n !== undefined && !Number.isNaN(n);
  const fmtInt = (n) => (isNum(n) ? d3.format(",")(Math.round(n)) : "—");
  const fmtCompact = (n) => {
    if (!isNum(n)) return "—";
    const abs = Math.abs(n);
    if (abs >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (abs >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return d3.format(",")(Math.round(n));
  };
  const fmtDec = (n, d = 2) => (isNum(n) ? n.toFixed(d) : "—");
  const fmtShare = (part, whole, d = 1) => (whole ? ((100 * part) / whole).toFixed(d) + "%" : "—");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // The last year is incomplete when the records stop before December.
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function partYear(dateMax) {
    const d = new Date(dateMax + "T00:00:00"), m = d.getMonth();
    return m < 11 ? { year: d.getFullYear(), name: `January–${MONTHS[m]} ${d.getFullYear()}`, note: (mark) => `${mark} ${d.getFullYear()} covers January to ${MONTHS[m]} only.` } : { year: null, name: "", note: () => "" };
  }

  // Who leads, one country or income group and one position (key "first" or
  // "last"): the gap in points between its share of that position and its share
  // of the author list, on joint papers. The margin comes with the data: how far
  // the share could move by chance alone, given each paper's own author list.
  function leadGap(c, key) {
    const gap = c[`joint_${key}`] / c[`joint_${key}_known`] - c.author_share, margin = c[`margin_${key}`];
    const points = 100 * gap, clear = Math.abs(gap) > margin;
    // Whole points, unless rounding would make a clear gap look equal to its margin.
    const d = clear && Math.round(Math.abs(points)) === Math.round(100 * margin) ? 1 : 0;
    return { points, clear, margin: 100 * margin, d };
  }
  const nPoints = (v, d) => { const t = Math.abs(v).toFixed(d); return `${t} ${t === "1" ? "point" : "points"}`; };
  const gapText = ({ points, clear, d }) => (clear ? `${nPoints(points, d)} ${points < 0 ? "fewer" : "more"}` : "no clear difference");
  const marginText = ({ margin, d }) => `Chance alone: up to ${nPoints(margin, d)} either way`;

  const themeFns = [], resizeFns = [];
  const isNarrow = () => window.matchMedia("(max-width: 760px)").matches;

  // -------------------------------------------------------------- tooltips
  const ttTitle = (t) => `<div class="tt-title">${t}</div>`;
  const ttRow = (label, value, color) =>
    `<div class="tt-row"><span class="k">${color ? `<i style="background:${color}"></i>` : ""}${label}</span><span>${value}</span></div>`;

  // Tooltip on a set of marks: follows a mouse, opens on a tap or click.
  function bindTip(sel, html) {
    sel
      .on("pointermove.tip", (evt, d) => {
        if (evt.pointerType !== "mouse") return;
        const h = html(d, evt);
        if (h) showTooltip(h, evt); else hideTooltip();
      })
      .on("pointerleave.tip", (evt) => { if (evt.pointerType === "mouse") hideTooltip(); })
      .on("click.tip", (evt, d) => { const h = html(d, evt); if (h) showTooltip(h, evt); });
    return sel;
  }

  // -------------------------------------------------------------- SVG frame
  function frame(svgId, { height, margin, label }) {
    const el = document.getElementById(svgId);
    if (!el) return null;
    const width = Math.max(240, el.clientWidth || el.parentNode.clientWidth || 480);
    const s = d3.select(el).attr("viewBox", `0 0 ${width} ${height}`).attr("height", height).attr("role", "group");
    if (label) s.attr("aria-label", label);
    s.selectAll("*").remove();
    const g = s.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
    return { s, g, width, height, margin, innerW: width - margin.left - margin.right, innerH: height - margin.top - margin.bottom };
  }

  function textWidth(texts, size = 12, weight = 400) {
    const c = textWidth.c || (textWidth.c = document.createElement("canvas").getContext("2d"));
    c.font = `${weight} ${size}px "DM Sans", system-ui, sans-serif`;
    return d3.max(texts, (t) => c.measureText(t).width) || 0;
  }

  // Push labels apart so none overlap, and keep the stack inside [0, max].
  function spread(items, gap, max) {
    items.sort((a, b) => a.y - b.y);
    for (let i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < gap) items[i].y = items[i - 1].y + gap;
    if (items.length && items[items.length - 1].y > max) {
      items[items.length - 1].y = max;
      for (let i = items.length - 2; i >= 0; i--) if (items[i + 1].y - items[i].y < gap) items[i].y = items[i + 1].y - gap;
    }
    return items;
  }

  // -------------------------------------------------------------- crosshair
  // One transparent layer per chart: mouse, tap, or focus + arrow keys.
  function crosshair(f, { x, steps, html, below, name }) {
    const focus = f.g.append("line").attr("class", "focus-line").attr("y1", 0).attr("y2", f.innerH).style("opacity", 0);
    const rect = f.g.insert("rect", below ? ":first-child" : null)
      .attr("class", "hit").attr("width", f.innerW).attr("height", f.innerH)
      .attr("tabindex", 0).attr("role", "img")
      .attr("aria-label", `${name || "Chart"}. Use the left and right arrow keys to read the values, or open the table.`);
    let at = steps.length - 1;
    const nearest = (evt) => {
      const px = d3.pointer(evt, f.g.node())[0];
      return d3.minIndex(steps, (v) => Math.abs(x(v) - px));
    };
    const show = (i, evt) => {
      at = i;
      const h = html(steps[i]);
      if (!h) return;
      focus.attr("x1", x(steps[i])).attr("x2", x(steps[i])).style("opacity", 1);
      if (evt) return showTooltip(h, evt);
      showTooltipAt(h, rect.node(), (r) => [(x(steps[i]) / f.innerW) * r.width, 20]);
      say(tooltipEl.textContent);
    };
    const clear = () => { focus.style("opacity", 0); hideTooltip(); };
    rect
      .on("pointermove", (evt) => { if (evt.pointerType === "mouse") show(nearest(evt), evt); })
      .on("pointerleave", (evt) => { if (evt.pointerType === "mouse") clear(); })
      .on("click.tip", (evt) => show(nearest(evt), evt))
      .on("focus", () => { if (!document.documentElement.dataset.input) show(at); })
      .on("blur", clear)
      .on("keydown", (evt) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[evt.key];
        if (!step) return;
        evt.preventDefault();
        show(Math.max(0, Math.min(steps.length - 1, at + step)));
      });
    return rect;
  }

  let live;
  function say(text) {
    if (!live) { live = document.createElement("div"); live.className = "vh"; live.setAttribute("aria-live", "polite"); document.body.appendChild(live); }
    live.textContent = text;
  }

  // ------------------------------------------------------------- line chart
  // rows: [{ [xKey]: ..., key: value }]; series: [{ key, label, color, end }]
  //   end        text at the end of the line (default: the value)
  //   dashedFrom draws the last stretch dashed, for a year that is not complete
  function lines(svgId, o) {
    const xs = o.rows.map((r) => r[o.xKey || "year"]);
    const xKey = o.xKey || "year";
    const drawn = o.series.filter((sp) => o.rows.some((r) => isNum(r[sp.key])));
    const vals = o.rows.flatMap((r) => drawn.map((sp) => r[sp.key])).filter(isNum);
    if (!vals.length) return;
    const domain = o.yDomain || [0, d3.max(vals) * 1.08 || 1];
    const fmt = o.fmt || fmtCompact;
    const y = d3.scaleLinear().domain(domain); if (!o.yExact) y.nice(o.yTicks || 4);
    const ticks = y.ticks(o.yTicks || 4);
    const last = (sp) => { const d = o.rows.filter((r) => isNum(r[sp.key])); return d[d.length - 1]; };
    const endText = (sp) => (sp.end !== undefined ? sp.end : fmt(last(sp)[sp.key]));
    const margin = {
      top: 12, bottom: o.xLabels ? 40 : 24,
      left: o.left || Math.ceil(textWidth(ticks.map(o.axisFmt || fmt))) + 10,
      right: Math.ceil(textWidth(drawn.map(endText), 12, 600)) + (o.endSwatch ? 28 : 14),
    };
    const f = frame(svgId, { height: o.height || 210, margin, label: o.name });
    if (!f) return;
    const { g, innerW, innerH } = f;
    y.range([innerH, 0]);
    const x = typeof xs[0] === "number"
      ? d3.scaleLinear().domain(d3.extent(xs)).range([6, innerW - 6])
      : d3.scalePoint().domain(xs).range([innerW * .06, innerW * .94]);

    g.append("g").selectAll("line").data(ticks).join("line").attr("class", "gridline").attr("x2", innerW).attr("y1", y).attr("y2", y);
    g.append("g").selectAll("text").data(ticks).join("text").attr("x", -8).attr("y", y).attr("dy", ".34em").attr("text-anchor", "end").text(o.axisFmt || fmt);
    g.append("line").attr("class", "baseline").attr("x2", innerW).attr("y1", innerH).attr("y2", innerH);
    if (o.xLabels) {
      const lab = g.append("g").selectAll("text").data(xs).join("text").attr("x", x).attr("y", innerH + 17).attr("text-anchor", "middle").attr("class", "t2");
      lab.each(function (v) { o.xLabels(v).forEach((line, i) => d3.select(this).append("tspan").attr("x", x(v)).attr("dy", i ? "1.2em" : 0).text(line)); });
    } else {
      const every = Math.max(1, Math.ceil(38 / Math.abs(x(xs[1]) - x(xs[0]))));
      const shown = xs.filter((v, i) => (xs.length - 1 - i) % every === 0);
      g.append("g").selectAll("text").data(shown).join("text").attr("x", x).attr("y", innerH + 17).attr("text-anchor", "middle").text((v) => v);
    }

    const ends = [];
    drawn.forEach((sp) => {
      const rows = o.rows.filter((r) => isNum(r[sp.key]));
      // Straight from point to point: nothing was measured between two years.
      const path = d3.line().x((d) => x(d[xKey])).y((d) => y(d[sp.key]));
      const solid = o.dashedFrom ? rows.filter((r) => r[xKey] <= o.dashedFrom) : rows;
      const tail = o.dashedFrom ? rows.filter((r) => r[xKey] >= o.dashedFrom) : [];
      const stroke = (rs) => g.append("path").attr("fill", "none").attr("stroke", sp.color).attr("stroke-width", 2)
        .attr("stroke-linejoin", "round").attr("stroke-linecap", "round").attr("opacity", sp.dim ? .14 : 1).attr("d", path(rs));
      stroke(solid);
      if (tail.length > 1) stroke(tail).attr("stroke-dasharray", "3 5");
      const e = rows[rows.length - 1];
      (o.markers ? rows : [e]).forEach((r) => g.append("circle").attr("cx", x(r[xKey])).attr("cy", y(r[sp.key])).attr("r", 4.5)
        .attr("fill", sp.color).attr("stroke", tok("--surface")).attr("stroke-width", 2).attr("opacity", sp.dim ? .14 : 1));
      if (!sp.dim) ends.push({ y: y(e[sp.key]), color: sp.color, text: endText(sp), x0: x(e[xKey]) });
    });
    spread(ends, 15, innerH).forEach((e) => {
      const lx = Math.max(...ends.map((d) => d.x0)) + 11;
      if (o.endSwatch) g.append("rect").attr("x", lx).attr("y", e.y - 1.5).attr("width", 10).attr("height", 3).attr("rx", 1.5).attr("fill", e.color);
      g.append("text").attr("class", "t2 b").attr("x", lx + (o.endSwatch ? 15 : 0)).attr("y", e.y).attr("dy", ".35em").text(e.text);
    });

    crosshair(f, {
      x, steps: xs, name: o.name,
      html: (v) => {
        const row = o.rows.find((r) => r[xKey] === v);
        if (row && o.tip) return o.tip(row);
        return row && ttTitle(v) + drawn.filter((sp) => !sp.dim).map((sp) => ttRow(sp.label, isNum(row[sp.key]) ? (o.tipFmt || fmt)(row[sp.key], row, sp) : "—", sp.color)).join("");
      },
    });
  }

  function legend(id, items, kind = "line") {
    const el = typeof id === "string" ? document.getElementById(id) : id;
    if (el) el.innerHTML = items.map((d) => `<span class="legend-item"><i class="${d.kind || kind}" style="${d.kind === "ring" ? "border-color" : "background"}:${d.color}"></i>${d.label}</span>`).join("");
  }

  // ---------------------------------------------------------- "Show table"
  // Every figure with data-table="key" gets a button that opens the same
  // numbers as a plain table. The builder runs when the table is opened and
  // again when the filters behind the chart change.
  const builders = new Map();
  function registerTable(key, build) { builders.set(key, build); wireTable(key); }
  function wireTable(key) {
    const host = document.querySelector(`[data-table="${key}"]`);
    if (!host || host.dataset.wired) { refreshTable(key); return; }
    host.dataset.wired = "1";
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "tbl-btn"; btn.textContent = "Show table";
    btn.setAttribute("aria-expanded", "false");
    const title = host.querySelector("h2, h3, h4");
    if (title) btn.setAttribute("aria-label", `Show table: ${title.textContent.trim()}`);
    const box = document.createElement("div");
    box.className = "tbl"; box.hidden = true; box.tabIndex = 0; box.setAttribute("role", "region");
    box.setAttribute("aria-label", `Table: ${title ? title.textContent.trim() : key}`);
    box.id = `tbl-${key}`; btn.setAttribute("aria-controls", box.id);
    (host.querySelector("[data-table-button]") || host.querySelector(".fig-head") || host).appendChild(btn);
    const away = document.querySelector(`[data-table-body="${key}"]`), target = away || host;
    target.appendChild(box);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const show = (open) => {
      box.hidden = !open;
      if (away) away.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "Hide table" : "Show table";
      refreshTable(key);
      // The table can open below the fold: bring it into view, no further than needed.
      if (open) target.scrollIntoView({ block: away && box.getBoundingClientRect().top > window.innerHeight * .75 ? "start" : "nearest", behavior: calm ? "auto" : "smooth" });
    };
    btn.addEventListener("click", () => show(box.hidden));
    if (away) {
      // This table opens away from its button, so it carries its own way back.
      const back = document.createElement("button");
      back.type = "button"; back.className = "tbl-btn tbl-back"; back.textContent = "Hide table";
      back.addEventListener("click", () => { show(false); btn.focus({ preventScroll: true }); btn.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" }); });
      target.insertBefore(back, box);
    }
  }
  function refreshTable(key) {
    const box = document.getElementById(`tbl-${key}`);
    if (!box || box.hidden) return;
    const t = builders.get(key)();
    const txt = new Set(t.text || [0]);
    box.innerHTML = `<table><caption><span>${esc(t.caption)}</span></caption><thead><tr>${t.head.map((h, i) => `<th scope="col"${txt.has(i) ? ' class="txt"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${t.rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td${txt.has(i) ? ' class="txt"' : ""}>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join("")}</tr>`).join("")}</tbody></table>`;
  }

  // ------------------------------------------- searchable, sortable country list
  function lookup(hostId, o) {
    const host = document.getElementById(hostId);
    if (!host) return;
    let sort = o.sort, dir = o.dir || -1, q = "";
    host.classList.add("lookup");
    host.innerHTML = `<input type="search" placeholder="Find a country" aria-label="Find a country in this list">
      <div class="scroll" tabindex="0" role="region" aria-label="${esc(o.caption)}"><table><caption class="vh">${esc(o.caption)}</caption><thead><tr>${o.cols.map((c) =>
        `<th scope="col" data-key="${c.key}"><button type="button">${c.label}</button></th>`).join("")}</tr></thead><tbody></tbody></table><p class="empty" hidden></p></div>`;
    const draw = () => {
      const col = o.cols.find((c) => c.key === sort);
      const rows = o.rows.filter((r) => r.economy.toLowerCase().includes(q))
        .sort((a, b) => {
          const va = col.value(a), vb = col.value(b);
          if (typeof va === "string") return dir * va.localeCompare(vb);
          return (isNum(vb) ? 1 : 0) - (isNum(va) ? 1 : 0) || dir * (va - vb) || a.economy.localeCompare(b.economy);
        });
      host.querySelectorAll("th[data-key]").forEach((th) => {
        if (th.dataset.key === sort) th.setAttribute("aria-sort", dir > 0 ? "ascending" : "descending"); else th.removeAttribute("aria-sort");
      });
      host.querySelector("tbody").innerHTML = rows.map((r) => `<tr>${o.cols.map((c, i) => (i
        ? `<td${c.few && c.few(r) ? ' class="few"' : ""}>${c.text(r)}</td>`
        : `<th scope="row"><span class="c"><i class="swatch" style="background:var(${INCOME_VAR[r.income_group] || "--muted"})" title="${esc(r.income_group || "")}"></i><span>${esc(r.economy)}<span class="vh">, ${esc(r.income_group || "")}</span></span></span></th>`)).join("")}</tr>`).join("");
      const empty = host.querySelector(".empty");
      empty.hidden = rows.length > 0;
      empty.textContent = o.empty;
    };
    host.querySelector("input").addEventListener("input", (evt) => { q = evt.target.value.trim().toLowerCase(); draw(); });
    host.querySelectorAll("th[data-key]").forEach((th) => th.querySelector("button").addEventListener("click", () => {
      const key = th.dataset.key;
      if (sort === key) dir = -dir; else { sort = key; dir = key === o.cols[0].key ? 1 : -1; }
      draw();
    }));
    draw();
  }

  // ------------------------------------------------- theme, menu, section links
  function theme() { return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"; }
  function wireTheme() {
    const btn = document.getElementById("theme-toggle");
    if (!btn) return;
    const name = () => {
      const label = theme() === "dark" ? "Switch to light theme" : "Switch to dark theme";
      btn.title = label; btn.setAttribute("aria-label", label);
    };
    name();
    btn.addEventListener("click", () => {
      const next = theme() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("theme", next); } catch (e) { /* private window */ }
      name();
      themeFns.forEach((fn) => fn());
    });
  }

  function wireMenu() {
    const menu = document.querySelector(".field-menu");
    if (!menu) return;
    document.addEventListener("click", (evt) => { if (!menu.contains(evt.target)) menu.open = false; });
    menu.addEventListener("keydown", (evt) => { if (evt.key === "Escape") { menu.open = false; menu.querySelector("summary").focus(); } });
  }

  function wireSections() {
    const nav = document.querySelector(".toc");
    if (!nav) return;
    const links = Array.from(nav.querySelectorAll("a"))
      .map((a) => ({ a, el: document.querySelector(a.getAttribute("href")) }))
      .filter((d) => d.el && !d.el.hidden);
    let current;
    const update = () => {
      const line = window.innerHeight * .32;
      let on = null;
      links.forEach((d) => { if (d.el.getBoundingClientRect().top <= line) on = d; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) on = links[links.length - 1];
      if (on === current) return;
      current = on;
      links.forEach((d) => { if (d === on) d.a.setAttribute("aria-current", "true"); else d.a.removeAttribute("aria-current"); });
      if (on && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: on.a.offsetLeft - nav.clientWidth / 2 + on.a.offsetWidth / 2 });
    };
    let queued = false;
    document.addEventListener("scroll", () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; update(); });
    }, { passive: true });
    update();
  }

  let lastW = window.innerWidth, timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    // Phones fire "resize" when the address bar hides: only a new width needs a redraw.
    timer = setTimeout(() => { if (window.innerWidth !== lastW) { lastW = window.innerWidth; resizeFns.forEach((fn) => fn()); } }, 150);
  });

  // Labels are measured before they are drawn, so wait for the fonts first
  // (or half a second, if they are slow), then draw everything once.
  function ready(fn) {
    const go = () => {
      const fonts = document.fonts
        ? Promise.race([Promise.all([document.fonts.load('400 12px "DM Sans"'), document.fonts.load('600 12px "DM Sans"')]), new Promise((r) => setTimeout(r, 500))])
        : Promise.resolve();
      fonts.catch(() => {}).then(fn);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  }
  // Charts can take focus, for the arrow keys. A click or tap should not draw
  // the keyboard focus frame around them, so remember what was used last.
  const root = document.documentElement;
  document.addEventListener("pointerdown", () => { root.dataset.input = "pointer"; }, true);
  document.addEventListener("keydown", (evt) => { if (!evt.metaKey && !evt.ctrlKey && !evt.altKey) delete root.dataset.input; }, true);

  ready(() => { wireTheme(); wireMenu(); wireSections(); });

  window.OKA = {
    INCOME_ORDER, INCOME_VAR, tok, incomeColor, shortIncome, isNum, fmtInt, fmtCompact, fmtDec, fmtShare, esc, isNarrow,
    ttTitle, ttRow, bindTip, frame, textWidth, spread, crosshair, lines, legend, registerTable, refreshTable, lookup, ready, partYear, MONTHS, leadGap, gapText, marginText, nPoints,
    onTheme: (fn) => themeFns.push(fn), onResize: (fn) => resizeFns.push(fn),
  };
})();
