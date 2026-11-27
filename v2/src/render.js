// Build the DOM once, then recompute geometry on every layout().
// Nothing here reads layout-dependent measurements — packing uses the
// deterministic label slot from scale.js, so layout() never forces reflow.

import {
  OFFSET_LEFT,
  ROW_HEIGHT,
  calcLength,
  lineFootprint,
  eventFootprint,
  packIntervals,
  niceYearStep,
  round2
} from "./scale.js";

export const KNOWN_THEMES = { ink: 1, paper: 1, ocean: 1, sunset: 1 };
const AGE_SLOT = 160; // show the inline date only when the label slot is roomy

export function isKnownTheme(name) {
  return typeof name === "string" && !!KNOWN_THEMES[name];
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function elHtml(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html != null) node.innerHTML = html;
  return node;
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

export function formatDate(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return "";
  return date.getFullYear() + "/" + pad2(date.getMonth() + 1) + "/" + pad2(date.getDate());
}

export function formatRange(start, end) {
  const a = formatDate(start);
  const b = formatDate(end);
  return a === b ? a : a + " ~ " + b;
}

// "1998–2006 · 3 段" — zoom-independent, computed once at build time.
function groupMeta(group) {
  const n = group.lines.length;
  if (!n) return "0 段";
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const line = group.lines[i];
    const y0 = line.dateStart.getFullYear();
    const y1 = line.dateEnd.getFullYear();
    if (y0 < minY) minY = y0;
    if (y1 > maxY) maxY = y1;
  }
  return minY + "–" + maxY + " · " + n + " 段";
}

// Grow/shrink `parent` to exactly `count` children of `tag`, reusing the rest.
function syncChildren(parent, tag, count) {
  let n = parent.children.length;
  while (n > count) {
    parent.removeChild(parent.lastElementChild);
    n--;
  }
  while (n < count) {
    parent.appendChild(document.createElement(tag));
    n++;
  }
  return parent.children;
}

// ---------------------------------------------------------------- build

export function build(container, model) {
  container.textContent = "";
  container.classList.add("markline");

  const theme = model.meta && model.meta.theme;
  if (typeof theme === "string" && KNOWN_THEMES[theme]) {
    container.setAttribute("data-theme", theme);
  }

  // top bar: title + zoom controls (kept outside the scroller)
  const top = el("header", "ml-top");
  const title = elHtml("div", "ml-title", model.title || "");
  const zoom = el("div", "ml-zoom");
  const btnOut = el("button", "ml-zb", "−");
  const factor = el("span", "ml-zf", "1.00×");
  const btnIn = el("button", "ml-zb", "+");
  const btnFit = el("button", "ml-zb ml-fit", "fit");
  btnOut.type = btnIn.type = btnFit.type = "button";
  btnOut.setAttribute("aria-label", "Zoom out");
  btnIn.setAttribute("aria-label", "Zoom in");
  btnFit.setAttribute("aria-label", "Fit timeline");
  zoom.appendChild(btnOut);
  zoom.appendChild(factor);
  zoom.appendChild(btnIn);
  zoom.appendChild(btnFit);
  top.appendChild(title);
  top.appendChild(zoom);

  // single scroll container: axis sticks to top, group chips stick to left
  const scroll = el("div", "ml-scroll");
  const content = el("div", "ml-content");
  const grid = el("div", "ml-grid");
  const axis = el("div", "ml-axis");
  const axisList = el("ol");
  axis.appendChild(axisList);
  const groupsEl = el("div", "ml-groups");
  content.appendChild(grid);
  content.appendChild(axis);
  content.appendChild(groupsEl);
  scroll.appendChild(content);
  container.appendChild(top);
  container.appendChild(scroll);

  // model nodes -> elements, for overlay hit-testing
  const info = new WeakMap();
  const groups = [];

  for (let g = 0; g < model.groups.length; g++) {
    const group = model.groups[g];
    const section = el("section", "ml-group");
    if (group.bg) section.style.setProperty("--group-bg", group.bg);
    if (group.fg) section.style.setProperty("--group-fg", group.fg);

    const ghead = el("header", "ml-ghead");
    const chip = el("div", "ml-gchip");
    const gbar = el("i", "ml-gbar");
    const gname = elHtml("b", "ml-gname", group.name || "");
    const gmeta = el("span", "ml-gmeta", groupMeta(group));
    chip.appendChild(gbar);
    chip.appendChild(gname);
    chip.appendChild(gmeta);
    ghead.appendChild(chip);

    const lanes = el("ol", "ml-lanes");
    const items = [];

    for (let i = 0; i < group.lines.length; i++) {
      const line = group.lines[i];
      const li = el("li", "ml-item");

      const track = el("ol", "ml-track");
      const evEls = [];
      for (let e = 0; e < line.events.length; e++) {
        const evLi = el("li", "ml-ev");
        track.appendChild(evLi);
        evEls.push(evLi);
        info.set(evLi, {
          kind: "event",
          event: line.events[e],
          line: line,
          group: group
        });
      }

      const label = el("span", "ml-label");
      const time = el("time", null, line.date);
      if (line.dateStart && !isNaN(line.dateStart.getTime())) {
        time.setAttribute("datetime", line.dateStart.toISOString().slice(0, 10));
      }
      const name = elHtml("span", "ml-name", line.name || "");
      label.appendChild(time);
      label.appendChild(name);

      li.appendChild(track);
      li.appendChild(label);
      lanes.appendChild(li);
      items.push({ el: li, track: track, label: label, time: time, evEls: evEls });

      info.set(li, { kind: "line", line: line, group: group });
    }

    section.appendChild(ghead);
    section.appendChild(lanes);
    groupsEl.appendChild(section);

    groups.push({
      el: section,
      lanes: lanes,
      items: items,
      group: group,
      laneOf: null,
      laneCount: 0
    });
  }

  return {
    root: container,
    top: top,
    title: title,
    zoom: zoom,
    factor: factor,
    btnOut: btnOut,
    btnIn: btnIn,
    btnFit: btnFit,
    scroll: scroll,
    content: content,
    grid: grid,
    axisList: axisList,
    groupsEl: groupsEl,
    groups: groups,
    info: info,
    showAge: !!(model.meta && model.meta.age === "show"),
    axisKey: ""
  };
}

// ---------------------------------------------------------------- layout

// Recompute all geometry for the given pixels-per-year.
// `repack` = false freezes lane assignments (gesture in progress) so rows
// don't hop around while the user is still dragging/wheeling.
export function layout(refs, model, pxPerYear, repack) {
  const originMs = model.originMs;
  const step = niceYearStep(pxPerYear);
  const firstYear = model.firstYear;
  const lastYear = model.lastYear;
  const domainEndMs = new Date(lastYear, 0, 1).getTime();

  // ---- year axis + grid (date-accurate column widths) ----
  const ticks = [];
  for (let y = firstYear; y < lastYear; y += step) {
    const yearMs = new Date(y, 0, 1).getTime();
    const nextMs = Math.min(new Date(y + step, 0, 1).getTime(), domainEndMs);
    ticks.push({
      year: y,
      age: y - firstYear,
      left: calcLength(yearMs - originMs, pxPerYear) + OFFSET_LEFT,
      width: calcLength(nextMs - yearMs, pxPerYear)
    });
  }

  const axisItems = syncChildren(refs.axisList, "li", ticks.length);
  const gridItems = syncChildren(refs.grid, "i", ticks.length);
  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i];
    axisItems[i].style.left = round2(t.left) + "px";
    axisItems[i].style.width = round2(Math.max(t.width, 0)) + "px";
    gridItems[i].style.left = round2(t.left) + "px";
  }

  // labels only change when the tick stride changes — skip the text writes
  const axisKey = step + "/" + firstYear + "/" + (refs.showAge ? 1 : 0);
  if (refs.axisKey !== axisKey) {
    refs.axisKey = axisKey;
    for (let i = 0; i < ticks.length; i++) {
      axisItems[i].textContent = refs.showAge
        ? ticks[i].year + " (" + ticks[i].age + ")"
        : String(ticks[i].year);
    }
  }

  // ---- groups: pack lines into lanes, then write geometry ----
  let maxX1 = 0;

  for (let g = 0; g < refs.groups.length; g++) {
    const gr = refs.groups[g];
    const lines = gr.group.lines;
    const fps = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      fps[i] = lineFootprint(lines[i], originMs, pxPerYear);
      if (fps[i].x1 > maxX1) maxX1 = fps[i].x1;
    }

    if (repack || !gr.laneOf) {
      const packed = packIntervals(
        fps.map(function (fp, i) {
          return { x0: fp.x0, x1: fp.x1, i: i };
        })
      );
      gr.laneOf = packed.laneOf;
      gr.laneCount = packed.laneCount;
    }

    gr.lanes.style.height = round2(gr.laneCount * ROW_HEIGHT) + "px";

    for (let i = 0; i < lines.length; i++) {
      const fp = fps[i];
      const item = gr.items[i];
      const line = lines[i];

      item.el.style.left = round2(fp.x0) + "px";
      item.el.style.top = round2(gr.laneOf[i] * ROW_HEIGHT) + "px";
      item.track.style.width = round2(fp.barW) + "px";

      if (fp.slot > 0) {
        item.label.hidden = false;
        item.label.style.width = round2(fp.slot) + "px";
        item.time.hidden = fp.slot < AGE_SLOT;
      } else {
        item.label.hidden = true;
      }

      for (let e = 0; e < line.events.length; e++) {
        const ep = eventFootprint(line.events[e], line.dateStart.getTime(), pxPerYear);
        const evEl = item.evEls[e];
        evEl.style.left = round2(ep.left) + "px";
        evEl.style.width = round2(ep.width) + "px";
      }
    }
  }

  // ---- content width: room for the longest (bar + label), or the axis ----
  const axisEnd = ticks.length
    ? ticks[ticks.length - 1].left + ticks[ticks.length - 1].width
    : OFFSET_LEFT;
  refs.content.style.width =
    round2(Math.max(maxX1 + 40, axisEnd + 8, OFFSET_LEFT + 40)) + "px";
}
