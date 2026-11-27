// Smoke-tests build()/layout() against a tiny DOM stub — enough to catch
// wiring errors and assert on the geometry those functions write. Not a
// browser; behaviour that needs real layout (sticky, tooltips) is checked
// by hand against v2/index.html.

// ---------- stub ----------

class StubStyle {
  constructor() {
    this._p = {};
  }
  setProperty(k, v) {
    this._p[k] = v;
  }
  getPropertyValue(k) {
    return this._p[k];
  }
}

class StubClassList {
  constructor(el) {
    this._el = el;
  }
  add(name) {
    const parts = this._el.className.split(/\s+/).filter(Boolean);
    if (parts.indexOf(name) < 0) parts.push(name);
    this._el.className = parts.join(" ");
  }
  remove(name) {
    this._el.className = this._el.className
      .split(/\s+/)
      .filter(function (n) {
        return n && n !== name;
      })
      .join(" ");
  }
  contains(name) {
    return this._el.className.split(/\s+/).indexOf(name) >= 0;
  }
}

class StubElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.style = new StubStyle();
    this.className = "";
    this.classList = new StubClassList(this);
    this._text = "";
    this.innerHTML = "";
    this.hidden = false;
    this.attrs = {};
    this.parentNode = null;
  }
  set textContent(v) {
    this._text = String(v);
    if (v === "" || v == null) this.children.length = 0;
  }
  get textContent() {
    return this._text;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append() {
    for (let i = 0; i < arguments.length; i++) this.appendChild(arguments[i]);
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i < 0) throw new Error("removeChild: not a child");
    this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  get lastElementChild() {
    return this.children.length ? this.children[this.children.length - 1] : null;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return k in this.attrs ? this.attrs[k] : null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  toISOString() {
    return "";
  }
}

globalThis.document = {
  createElement: function (tag) {
    return new StubElement(tag);
  }
};

const { parse } = await import("./src/parse.js");
const { build, layout } = await import("./src/render.js");
const {
  lineFootprint,
  labelSlotWidth,
  LABEL_GAP,
  ROW_HEIGHT,
  MIN_PX_PER_YEAR
} = await import("./src/scale.js");

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) {
    passed++;
    console.log("  ok  " + label);
  } else {
    failed++;
    console.log("  FAIL " + label);
  }
}
function eq(a, b, label) {
  ok(a === b, label + (a === b ? "" : "  (got " + a + ", want " + b + ")"));
}
function near(a, b, tol, label) {
  ok(Math.abs(a - b) <= tol, label + (Math.abs(a - b) <= tol ? "" : "  (got " + a + ", want ~" + b + ")"));
}
function px(value) {
  return parseFloat(value);
}

const MD = [
  "# 标题",
  "- theme: paper",
  "- year-length: 100",
  "",
  "## 组一 {#c8daf0,#036}",
  "- 2000~2001 A",
  "  - 2000/05 事件 A1",
  "- 2000/06~2002 B",
  "- 2003~2004 C",
  "",
  "## 组二",
  "- 1998~1999 D"
].join("\n");

const model = parse(MD);

console.log("build()");
{
  const root = new StubElement("div");
  const refs = build(root, model);

  eq(root.className, "markline", "root gets the .markline class");
  eq(root.getAttribute("data-theme"), "paper", "known theme becomes data-theme");
  eq(refs.groups.length, 2, "one refs.groups entry per model group");
  eq(refs.groups[0].items.length, 3, "group 1 has 3 line elements");
  eq(refs.groups[1].items.length, 1, "group 2 has 1 line element");
  eq(refs.groups[0].items[0].evEls.length, 1, "sub-event element created");
  eq(
    refs.groups[0].el.style.getPropertyValue("--group-bg"),
    "#c8daf0",
    "inline --group-bg from {#bg,#fg}"
  );
  eq(
    refs.groups[0].el.style.getPropertyValue("--group-fg"),
    "#036",
    "inline --group-fg from {#bg,#fg}"
  );
  ok(!refs.groups[1].el.style.getPropertyValue("--group-bg"), "zebra group gets no inline colour");

  // overlay hit-testing map
  eq(refs.info.has(refs.groups[0].items[0].el), true, "line element registered in info");
  eq(refs.info.has(refs.groups[0].items[0].evEls[0]), true, "event element registered in info");
  eq(refs.info.get(refs.groups[0].items[0].evEls[0]).kind, "event", "event info kind");
  eq(refs.info.get(refs.groups[0].items[0].el).kind, "line", "line info kind");
  eq(refs.showAge, false, "age meta off");
}

console.log("layout() — hand-calc lanes");
{
  const root = new StubElement("div");
  const refs = build(root, model);
  layout(refs, model, 100, true);

  const g0 = refs.groups[0];
  eq(g0.laneCount, 2, "A/B/C pack into 2 lanes");
  eq(g0.laneOf[0], 0, "A -> lane 0");
  eq(g0.laneOf[1], 1, "B -> lane 1");
  eq(g0.laneOf[2], 0, "C -> lane 0");
  eq(px(g0.lanes.style.height), 2 * ROW_HEIGHT, "lanes height = laneCount * ROW_HEIGHT");

  // geometry matches lineFootprint exactly
  const fps = model.groups[0].lines.map(function (line) {
    return lineFootprint(line, model.originMs, 100);
  });
  for (let i = 0; i < 3; i++) {
    near(px(g0.items[i].el.style.left), fps[i].x0, 0.02, "line " + i + " left = x0");
    near(px(g0.items[i].el.style.top), g0.laneOf[i] * ROW_HEIGHT, 0.02, "line " + i + " top = lane * ROW_HEIGHT");
    near(px(g0.items[i].track.style.width), fps[i].barW, 0.02, "line " + i + " bar width");
    near(px(g0.items[i].label.style.width), fps[i].slot, 0.02, "line " + i + " label slot width");
    eq(g0.items[i].label.hidden, fps[i].slot === 0, "line " + i + " label visibility");
  }

  // no two items share a lane and overlap horizontally
  let clean = true;
  for (let a = 0; a < 3; a++) {
    for (let b = a + 1; b < 3; b++) {
      const topA = px(g0.items[a].el.style.top);
      const topB = px(g0.items[b].el.style.top);
      if (topA !== topB) continue;
      const a0 = px(g0.items[a].el.style.left);
      const a1 = a0 + fps[a].x1 - fps[a].x0;
      const b0 = px(g0.items[b].el.style.left);
      if (b0 < a1 && a0 < b0 + (fps[b].x1 - fps[b].x0)) clean = false;
    }
  }
  ok(clean, "no same-lane overlaps in the written geometry");

  // content width covers the furthest footprint
  let maxX1 = 0;
  for (let g = 0; g < refs.groups.length; g++) {
    const lines = model.groups[g].lines;
    for (let i = 0; i < lines.length; i++) {
      const fp = lineFootprint(lines[i], model.originMs, 100);
      if (fp.x1 > maxX1) maxX1 = fp.x1;
    }
  }
  ok(px(refs.content.style.width) >= maxX1, "content width covers the longest row");

  // axis + grid got one node per tick
  const tickCount = refs.axisList.children.length;
  ok(tickCount > 2, "axis produced ticks (" + tickCount + ")");
  eq(refs.grid.children.length, tickCount, "grid lines match axis ticks");
  eq(refs.axisList.children[0].textContent, "1998", "first tick is firstYear");
}

console.log("layout() — zoom");
{
  const root = new StubElement("div");
  const refs = build(root, model);
  layout(refs, model, 100, true);

  // freeze lanes, zoom out hard: bars shrink but rows must not hop
  layout(refs, model, MIN_PX_PER_YEAR, false);
  eq(refs.groups[0].laneOf[1], 1, "lanes frozen during a gesture");
  const w1 = px(refs.groups[0].items[0].track.style.width);
  ok(w1 > 0, "bar width still written when frozen");

  // label slots vanish at low zoom
  eq(labelSlotWidth(MIN_PX_PER_YEAR), 0, "slot is 0 at the zoom floor");
  eq(refs.groups[0].items[0].label.hidden, true, "labels hidden at the zoom floor");

  // then the idle repack settles it
  layout(refs, model, MIN_PX_PER_YEAR, true);
  ok(refs.groups[0].laneCount >= 1, "repack produces lanes at the zoom floor");
  let clean = true;
  const fps = model.groups[0].lines.map(function (line) {
    return lineFootprint(line, model.originMs, MIN_PX_PER_YEAR);
  });
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      if (refs.groups[0].laneOf[i] !== refs.groups[0].laneOf[j]) continue;
      if (fps[j].x0 < fps[i].x1 && fps[i].x0 < fps[j].x1) clean = false;
    }
  }
  ok(clean, "repacked lanes are overlap-free at the zoom floor");

  // zoom back in: labels return and the slot grows
  layout(refs, model, 300, true);
  eq(refs.groups[0].items[0].label.hidden, false, "labels return when zoomed in");
  eq(labelSlotWidth(300), 240, "slot capped at 240");
  near(px(refs.groups[0].items[0].label.style.width), 240, 0.02, "written slot width matches");
  eq(refs.groups[0].items[0].time.hidden, false, "inline date shown in a roomy slot");

  // sub-event geometry tracks the parent bar
  const evEl = refs.groups[0].items[0].evEls[0];
  ok(evEl.style.left !== "", "event left written");
  ok(evEl.style.width !== "", "event width written");
}

console.log("layout() — empty model");
{
  const root = new StubElement("div");
  const empty = parse("");
  const refs = build(root, empty);
  layout(refs, empty, 100, true);
  eq(refs.groups.length, 0, "no groups, no crash");
  ok(px(refs.content.style.width) > 0, "content still has a width");
  ok(refs.axisList.children.length > 0, "axis still renders a domain");
}

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
