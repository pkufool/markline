// Node-side checks for the pure modules (parse.js / scale.js). No DOM needed.
// Run: node check.js  (from v2/)

import {
  parse,
  parseDate,
  parseDateEnd,
  parseGroupColors
} from "./src/parse.js";
import {
  OFFSET_LEFT,
  labelSlotWidth,
  lineFootprint,
  eventFootprint,
  packIntervals,
  niceYearStep,
  calcLength,
  MS_PER_YEAR
} from "./src/scale.js";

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

function eq(actual, expected, label) {
  const same = actual === expected;
  ok(same, label + (same ? "" : "  (got " + actual + ", want " + expected + ")"));
}

function near(actual, expected, tol, label) {
  const same = Math.abs(actual - expected) <= tol;
  ok(same, label + (same ? "" : "  (got " + actual + ", want ~" + expected + ")"));
}

console.log("parseDate / parseDateEnd");
{
  const d = parseDate("2014/06/28");
  eq(d.getFullYear(), 2014, "year");
  eq(d.getMonth(), 5, "month is 0-based");
  eq(d.getDate(), 28, "day");

  eq(parseDate("2000").getDate(), 1, "bare year starts Jan 1");
  eq(parseDateEnd("2000").getFullYear(), 2001, "bare year end covers the whole year");
  eq(parseDateEnd("2000/06").getFullYear(), 2000, "bare month end, same year");
  eq(parseDateEnd("2000/06").getMonth(), 6, "bare month end, next month");
  eq(parseDateEnd("2000/12").getMonth(), 0, "bare month end rolls the year");
  eq(parseDateEnd("2000/06/28").getDate(), 28, "full day end is the same instant");
  eq(parseDate("") instanceof Date, true, "empty start is now");
  eq(parseDateEnd("") instanceof Date, true, "open range end is now");
}

console.log("parseGroupColors");
{
  eq(parseGroupColors("#c8daf0").bg, "#c8daf0", "1 segment = bg");
  eq(parseGroupColors("#c8daf0").fg, null, "1 segment leaves fg unset");
  eq(parseGroupColors("#f5e6d3,#7a4a20").fg, "#7a4a20", "2 segments = bg,fg");
  eq(parseGroupColors("#036").bg, "#036", "3-digit hex");
  eq(parseGroupColors("red").bg, null, "invalid token drops out");
  eq(parseGroupColors("#zzzzzz,#fff").bg, null, "invalid bg drops out");
  eq(parseGroupColors("#zzzzzz,#fff").fg, "#fff", "valid fg still applies");
}

console.log("labelSlotWidth tiers");
{
  eq(labelSlotWidth(8), 0, "ppy<24 -> no labels");
  eq(labelSlotWidth(23.9), 0, "still none just under 24");
  eq(labelSlotWidth(24), 48, "24..60 -> 48");
  eq(labelSlotWidth(59), 48, "still 48 just under 60");
  eq(labelSlotWidth(60), 48, "60..150 -> 0.8*ppy");
  eq(labelSlotWidth(100), 80, "100 -> 80");
  eq(labelSlotWidth(149), 119, "149 -> 119");
  eq(labelSlotWidth(150), 240, ">=150 -> cap 240");
  eq(labelSlotWidth(3000), 240, "capped at high zoom too");
}

console.log("niceYearStep");
{
  eq(niceYearStep(100), 1, "100px/yr -> 1yr ticks (56px min)");
  eq(niceYearStep(30), 2, "30px/yr -> 2yr");
  eq(niceYearStep(8), 10, "8px/yr -> 10yr");
  eq(niceYearStep(3000), 1, "zoomed in -> 1yr");
}

console.log("packIntervals — hand-calc case");
{
  // 2000~2001 A / 2000/06~2002 B / 2003~2004 C at the default scale.
  // A=[30, 320]  B=[72, 420]  C=[330, 620]  ->  A lane0, B lane1, C lane0
  const model = parse(
    ["# t", "## g", "- 2000~2001 A", "- 2000/06~2002 B", "- 2003~2004 C"].join("\n")
  );
  const lines = model.groups[0].lines;
  const ppy = 100;
  const fps = lines.map(function (line) {
    return lineFootprint(line, model.originMs, ppy);
  });

  near(fps[0].x0, 30, 0.01, "A.x0 = OFFSET_LEFT (starts at origin)");
  ok(fps[1].x0 < fps[0].x1, "A and B overlap (B starts inside A)");
  ok(fps[1].x1 > fps[2].x0, "B ends after C starts");

  const packed = packIntervals(
    fps.map(function (fp, i) {
      return { x0: fp.x0, x1: fp.x1, i: i };
    })
  );
  eq(packed.laneOf[0], 0, "A -> lane 0");
  eq(packed.laneOf[1], 1, "B -> lane 1 (overlaps A)");
  eq(packed.laneOf[2], 0, "C -> lane 0 (A's row is free again)");
  eq(packed.laneCount, 2, "exactly 2 lanes — the point of Feature 1");
}

console.log("packIntervals — invariants");
{
  // no two intervals on one lane may overlap; lanes are provably minimal
  const items = [];
  let seed = 42;
  function rnd() {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  }
  for (let i = 0; i < 200; i++) {
    const x0 = Math.floor(rnd() * 1000);
    const x1 = x0 + 1 + Math.floor(rnd() * 80);
    items.push({ x0: x0, x1: x1, i: i });
  }
  const packed = packIntervals(items);
  const byLane = [];
  for (let i = 0; i < items.length; i++) {
    const lane = packed.laneOf[i];
    (byLane[lane] || (byLane[lane] = [])).push(items[i]);
  }
  let noOverlap = true;
  for (let k = 0; k < byLane.length; k++) {
    const row = byLane[k].sort(function (a, b) {
      return a.x0 - b.x0;
    });
    for (let n = 1; n < row.length; n++) {
      if (row[n].x0 < row[n - 1].x1) noOverlap = false;
    }
  }
  ok(noOverlap, "no overlapping intervals share a lane");

  // minimality: the max depth of any x equals the lane count
  let maxDepth = 0;
  for (let x = 0; x <= 1080; x++) {
    let depth = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i].x0 <= x && x < items[i].x1) depth++;
    }
    if (depth > maxDepth) maxDepth = depth;
  }
  eq(packed.laneCount, maxDepth, "lane count equals the max overlap depth");
}

console.log("lineFootprint uses the clamped bar width");
{
  const line = {
    dateStart: new Date(2000, 0, 1),
    dateEnd: new Date(2000, 0, 2), // one day
    events: []
  };
  const fp = lineFootprint(line, line.dateStart.getTime(), 100);
  eq(fp.barW, 8, "sub-8px bar is clamped to MIN_BAR_W");
  near(fp.x1 - fp.x0, 8 + 10 + 80, 0.01, "footprint = clamped bar + gap + label slot");

  const wide = lineFootprint(
    { dateStart: new Date(2000, 0, 1), dateEnd: new Date(2002, 0, 1), events: [] },
    new Date(2000, 0, 1).getTime(),
    100
  );
  ok(wide.barW > 8, "long bars are not clamped");
}

console.log("eventFootprint");
{
  const start = new Date(2000, 0, 1);
  const ep = eventFootprint(
    { dateStart: new Date(2000, 0, 1), dateEnd: new Date(2000, 0, 1) },
    start.getTime(),
    100
  );
  eq(ep.width, 8, "instant event gets MIN_EVENT_W");
  near(ep.left, -4, 0.01, "instant event is re-centred on its date");

  const ep2 = eventFootprint(
    { dateStart: new Date(2001, 0, 1), dateEnd: new Date(2002, 0, 1) },
    start.getTime(),
    100
  );
  near(ep2.left, calcLength(366 * 24 * 3600 * 1000, 100), 1, "event left is offset from the line start");
}

console.log("parse() document");
{
  const md = [
    "# 我的人生",
    "- theme: paper",
    "- age: show",
    "- year-length: 120",
    "",
    "## 装箱演示 {#c8daf0,#036}",
    "- 2000~2001 A",
    "  - 2000/05 一次比赛",
    "- 2003~2004 C",
    "",
    "## 乱序 {#bad-color}",
    "- 2030~2031 未来",
    "- 1995 过去"
  ].join("\n");

  const m = parse(md);
  eq(m.title, "我的人生", "title");
  eq(m.meta.theme, "paper", "theme meta");
  eq(m.meta.age, "show", "age meta");
  eq(m.meta["year-length"], "120", "year-length meta");
  eq(m.groups.length, 2, "two groups");

  const g0 = m.groups[0];
  eq(g0.name, "装箱演示", "group name has the color suffix stripped");
  eq(g0.bg, "#c8daf0", "group bg");
  eq(g0.fg, "#036", "group fg");
  eq(g0.lines.length, 2, "two lines");
  eq(g0.lines[0].events.length, 1, "sub-event parsed");
  eq(g0.lines[0].events[0].name, "一次比赛", "sub-event name");

  const g1 = m.groups[1];
  eq(g1.bg, null, "invalid group color drops out");
  eq(g1.lines[0].name, "未来", "out-of-order: source order preserved by parse");

  // domain comes from the top-level lines only
  eq(m.firstYear, 1995, "firstYear is the earliest line start");
  // `2030~2031` runs to the end of 2031 (2032-01-01), so maxYear is 2032
  eq(m.lastYear, 2032 + 2, "lastYear = maxYear + 2");
  eq(m.origin.getMonth(), 0, "origin is Jan 1");
  eq(m.origin.getDate(), 1, "origin is Jan 1");
}

console.log("calcLength");
{
  near(calcLength(MS_PER_YEAR, 100), 100, 0.001, "one year at 100px = 100px");
  near(calcLength(MS_PER_YEAR / 2, 80), 40, 0.001, "half year at 80px = 40px");
  eq(calcLength(0, 100), 0, "zero distance");
}

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
