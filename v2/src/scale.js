// Pure geometry / packing helpers. No DOM, no dependencies.

export const OFFSET_LEFT = 30;
export const MIN_BAR_W = 8;
export const ROW_HEIGHT = 24; // keep in sync with .ml-item height in markline.css
export const LABEL_GAP = 10; // gap between bar and label; keep in sync with .ml-label margin-left
export const MIN_EVENT_W = 8;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const MS_PER_YEAR = 365.24 * MS_PER_DAY;
export const MIN_PX_PER_YEAR = 8;
export const MAX_PX_PER_YEAR = 3000;
export const DEFAULT_PX_PER_YEAR = 100;
export const MIN_YEAR_LABEL_PX = 56;

export function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

export function round2(value) {
  return Math.round(value * 100) / 100;
}

// Pixels for a time distance (ms) at the given pixels-per-year scale.
export function calcLength(distanceMs, pxPerYear) {
  return (distanceMs / MS_PER_YEAR) * pxPerYear;
}

// Fixed label slot reserved to the right of each bar. Deterministic from the
// zoom level (never measured from text) and counted into the packing
// footprint, so labels can never collide with the next bar on the same lane.
export function labelSlotWidth(pxPerYear) {
  if (pxPerYear < 24) return 0;
  if (pxPerYear < 60) return 48;
  if (pxPerYear < 150) return Math.round(pxPerYear * 0.8);
  return 240;
}

// Horizontal footprint of one top-level line at the given scale.
// barW is the *clamped* pixel width — packing must use it, otherwise bars that
// were widened to MIN_BAR_W at low zoom would overlap visually on one lane.
export function lineFootprint(line, originMs, pxPerYear) {
  const slot = labelSlotWidth(pxPerYear);
  const x0 = calcLength(line.dateStart.getTime() - originMs, pxPerYear) + OFFSET_LEFT;
  const rawW = calcLength(line.dateEnd.getTime() - line.dateStart.getTime(), pxPerYear);
  const barW = Math.max(MIN_BAR_W, rawW);
  const x1 = x0 + barW + (slot > 0 ? LABEL_GAP + slot : 0);
  return { x0, x1, barW, slot };
}

// Sub-event geometry, relative to its parent line's track (left edge = line start).
export function eventFootprint(event, lineDateStartMs, pxPerYear) {
  const start = calcLength(event.dateStart.getTime() - lineDateStartMs, pxPerYear);
  let width = calcLength(event.dateEnd.getTime() - event.dateStart.getTime(), pxPerYear);
  let left = start;
  if (width < MIN_EVENT_W) {
    width = MIN_EVENT_W;
    left = start - MIN_EVENT_W / 2;
  }
  return { left, width };
}

// Optimal interval partitioning (min lanes): sort by start, first-fit.
// items: [{ x0, x1, i }] where `i` is the caller's index.
// Returns { laneOf: number[], laneCount } with laneOf indexed by `i`.
export function packIntervals(items) {
  const sorted = items.slice().sort(function (a, b) {
    return a.x0 - b.x0 || a.i - b.i;
  });
  const laneEnds = [];
  const laneOf = new Array(items.length);
  for (let n = 0; n < sorted.length; n++) {
    const item = sorted[n];
    let lane = -1;
    for (let k = 0; k < laneEnds.length; k++) {
      if (laneEnds[k] <= item.x0) {
        lane = k;
        break;
      }
    }
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.x1);
    } else {
      laneEnds[lane] = item.x1;
    }
    laneOf[item.i] = lane;
  }
  return { laneOf: laneOf, laneCount: laneEnds.length };
}

const YEAR_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

// Axis tick density: coarsest step whose columns are still readable.
export function niceYearStep(pxPerYear, minLabelPx) {
  const need = (minLabelPx || MIN_YEAR_LABEL_PX) / pxPerYear;
  for (let s = 0; s < YEAR_STEPS.length; s++) {
    if (YEAR_STEPS[s] >= need) return YEAR_STEPS[s];
  }
  return YEAR_STEPS[YEAR_STEPS.length - 1];
}
