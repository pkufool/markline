// Public entry: createTimeline(element, { markdown | data }).
// Owns the zoom state (a single px_per_year), input arbitration and the
// rAF/debounce schedule. Geometry lives in scale.js, DOM in render.js.

import { parse, finalize } from "./parse.js";
import {
  OFFSET_LEFT,
  MS_PER_YEAR,
  MIN_PX_PER_YEAR,
  MAX_PX_PER_YEAR,
  DEFAULT_PX_PER_YEAR,
  clamp
} from "./scale.js";
import { build, layout, isKnownTheme } from "./render.js";
import { attachOverlay } from "./overlay.js";

const PACK_DEBOUNCE = 150; // ms of zoom idle before lanes are re-packed
const ZOOM_STEP = 1.25; // button step
const WHEEL_BASE = 1.0015; // per normalized wheel pixel

function toDate(value) {
  if (value instanceof Date) return value;
  if (value == null) return new Date();
  return new Date(value);
}

// Accept the parse() model shape as-is; just make sure Dates are Dates.
function modelFromData(data) {
  const groupsIn = data && data.groups ? data.groups : [];
  return finalize({
    title: data.title || "",
    meta: data.meta || {},
    groups: groupsIn.map(function (g) {
      return {
        name: g.name || "",
        nameText: g.nameText || "",
        bg: g.bg || null,
        fg: g.fg || null,
        lines: (g.lines || []).map(function (line) {
          return {
            date: line.date || "",
            dateStart: toDate(line.dateStart),
            dateEnd: toDate(line.dateEnd),
            name: line.name || "",
            nameText: line.nameText || "",
            events: (line.events || []).map(function (ev) {
              return {
                date: ev.date || "",
                dateStart: toDate(ev.dateStart),
                dateEnd: toDate(ev.dateEnd),
                name: ev.name || "",
                nameText: ev.nameText || ""
              };
            })
          };
        })
      };
    })
  });
}

export function createTimeline(container, options) {
  options = options || {};
  if (!container || !container.appendChild) {
    throw new TypeError("createTimeline: container must be an element");
  }

  const model =
    options.data != null
      ? modelFromData(options.data)
      : parse(options.markdown == null ? "" : options.markdown);

  const yearLength = parseFloat(model.meta && model.meta["year-length"]);
  const basePpy =
    isFinite(yearLength) && yearLength > 0 ? yearLength : DEFAULT_PX_PER_YEAR;

  const refs = build(container, model);

  let ppy = clamp(basePpy, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
  let targetPpy = ppy;
  let anchorX = null; // client X the zoom is focused on (null = no anchor)

  let rafId = 0;
  let packTimer = 0;
  let wantRepack = false;
  let destroyed = false;

  // ---- theme ----

  let themeLink = null;

  function applyTheme(theme) {
    if (themeLink && themeLink.parentNode) {
      themeLink.parentNode.removeChild(themeLink);
    }
    themeLink = null;
    if (!theme) {
      container.removeAttribute("data-theme");
      return;
    }
    if (isKnownTheme(theme)) {
      container.setAttribute("data-theme", theme);
      return;
    }
    // anything else is treated as a custom stylesheet URL (README compat)
    container.removeAttribute("data-theme");
    themeLink = document.createElement("link");
    themeLink.rel = "stylesheet";
    themeLink.href = theme;
    document.head.appendChild(themeLink);
  }

  const metaTheme = model.meta && model.meta.theme;
  if (typeof metaTheme === "string" && !isKnownTheme(metaTheme)) {
    applyTheme(metaTheme);
  }

  // ---- zoom anchor ----

  // Vertical anchor: the group sitting at the top of the viewport and how far
  // into it we are. Only meaningful when lane counts (and thus heights) change,
  // i.e. on a repack — during a gesture rows are frozen so nothing moves.
  function captureVertical() {
    const st = refs.scroll.scrollTop;
    for (let g = 0; g < refs.groups.length; g++) {
      const node = refs.groups[g].el;
      const top = node.offsetTop;
      const h = node.offsetHeight;
      if (st < top + h || g === refs.groups.length - 1) {
        return { g: g, intra: h > 0 ? (st - top) / h : 0 };
      }
    }
    return null;
  }

  function restoreVertical(anchor) {
    if (!anchor) return;
    const gr = refs.groups[anchor.g];
    if (!gr) return;
    refs.scroll.scrollTop = gr.el.offsetTop + anchor.intra * gr.el.offsetHeight;
  }

  function updateFactor() {
    const f = ppy / basePpy;
    refs.factor.textContent = (Math.round(f * 100) / 100).toFixed(2) + "×";
  }

  // The one place px_per_year actually changes.
  // `anchorClientX` keeps the time under that x pinned; `repack` re-runs packing.
  function applyZoom(newPpy, anchorClientX, repack) {
    newPpy = clamp(newPpy, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
    const changed = newPpy !== ppy;

    let timeAt = null;
    let mx = 0;
    if (changed && anchorClientX != null) {
      const rect = refs.scroll.getBoundingClientRect();
      mx = anchorClientX - rect.left;
      timeAt = (refs.scroll.scrollLeft + mx - OFFSET_LEFT) / ppy;
    }
    const vertical = repack ? captureVertical() : null;

    ppy = newPpy;
    targetPpy = newPpy;
    layout(refs, model, ppy, repack);
    updateFactor();

    if (timeAt != null) {
      refs.scroll.scrollLeft = timeAt * ppy + OFFSET_LEFT - mx;
    }
    if (vertical) restoreVertical(vertical);
  }

  function flush(repack) {
    if (targetPpy === ppy && !repack) return;
    applyZoom(targetPpy, anchorX, repack);
  }

  function schedule(repack) {
    if (repack) wantRepack = true;
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      const r = wantRepack;
      wantRepack = false;
      flush(r);
    });
  }

  function scheduleRepack() {
    if (packTimer) clearTimeout(packTimer);
    packTimer = setTimeout(function () {
      packTimer = 0;
      schedule(true);
    }, PACK_DEBOUNCE);
  }

  // Gesture zoom: lanes frozen now, re-packed once the user pauses.
  function gestureZoom(newPpy, clientX) {
    targetPpy = clamp(newPpy, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
    anchorX = clientX == null ? null : clientX;
    schedule(false);
    scheduleRepack();
  }

  // ---- wheel (Ctrl/⌘ + wheel = zoom around the cursor) ----

  function normalizeDeltaY(e) {
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= refs.scroll.clientHeight;
    return dy;
  }

  function onWheel(e) {
    if (!(e.ctrlKey || e.metaKey)) return; // plain wheel keeps native v-scroll
    e.preventDefault();
    gestureZoom(targetPpy * Math.pow(WHEEL_BASE, -normalizeDeltaY(e)), e.clientX);
  }

  // ---- drag pan (mouse / pen; touch pan is native) ----

  let drag = null;

  function onPointerDown(e) {
    if (e.pointerType === "touch") return;
    if (e.button != null && e.button !== 0) return;
    if (pinch.active) return;
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left: refs.scroll.scrollLeft,
      top: refs.scroll.scrollTop
    };
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    refs.scroll.scrollLeft = drag.left - (e.clientX - drag.x);
    refs.scroll.scrollTop = drag.top - (e.clientY - drag.y);
  }

  function onPointerUp(e) {
    if (drag && e.pointerId === drag.id) drag = null;
  }

  // ---- two-finger pinch (touch) ----
  // touch-action: pan-x pan-y keeps one-finger pan native but would also let
  // the browser eat two-finger drags, so we preventDefault those and zoom
  // around the gesture midpoint ourselves.

  const pinch = { active: false, dist: 0, ppy: 0 };

  function touchDistance(touches) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy) || 1;
  }

  function onTouchStart(e) {
    if (e.touches.length === 2) {
      drag = null;
      pinch.active = true;
      pinch.dist = touchDistance(e.touches);
      pinch.ppy = targetPpy;
    }
  }

  function onTouchMove(e) {
    if (e.touches.length < 2) return;
    e.preventDefault(); // stop native pan/page-zoom on the two-finger gesture
    if (!pinch.active) return;
    gestureZoom(
      pinch.ppy * (touchDistance(e.touches) / pinch.dist),
      (e.touches[0].clientX + e.touches[1].clientX) / 2
    );
  }

  function onTouchEnd(e) {
    if (pinch.active && e.touches.length < 2) {
      pinch.active = false;
      scheduleRepack();
    }
  }

  // ---- wiring ----

  const scrollOpts = { passive: false };
  refs.root.addEventListener("wheel", onWheel, scrollOpts);
  refs.scroll.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  refs.scroll.addEventListener("touchstart", onTouchStart, { passive: true });
  refs.scroll.addEventListener("touchmove", onTouchMove, scrollOpts);
  refs.scroll.addEventListener("touchend", onTouchEnd, { passive: true });
  refs.scroll.addEventListener("touchcancel", onTouchEnd, { passive: true });

  function stop(e) {
    e.stopPropagation();
  }
  refs.zoom.addEventListener("pointerdown", stop);
  refs.zoom.addEventListener("mousedown", stop);

  refs.btnIn.addEventListener("click", function () {
    targetPpy = clamp(targetPpy * ZOOM_STEP, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
    anchorX = null;
    applyZoom(targetPpy, null, true);
  });
  refs.btnOut.addEventListener("click", function () {
    targetPpy = clamp(targetPpy / ZOOM_STEP, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
    anchorX = null;
    applyZoom(targetPpy, null, true);
  });

  function zoomToFit() {
    const years =
      (new Date(model.lastYear, 0, 1).getTime() - model.originMs) / MS_PER_YEAR;
    const avail = refs.scroll.clientWidth - OFFSET_LEFT - 24;
    const fit = years > 0 ? avail / years : DEFAULT_PX_PER_YEAR;
    targetPpy = clamp(fit, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
    anchorX = null;
    applyZoom(targetPpy, null, true);
    refs.scroll.scrollLeft = 0;
    refs.scroll.scrollTop = 0;
  }

  refs.btnFit.addEventListener("click", zoomToFit);

  // ---- first paint ----

  applyZoom(ppy, null, true);
  updateFactor();

  const overlay = attachOverlay(refs);

  // ---- public API ----

  return {
    getZoom: function () {
      return ppy / basePpy;
    },
    setZoom: function (factor) {
      const f = Number(factor);
      if (!isFinite(f) || f <= 0) return;
      targetPpy = clamp(f * basePpy, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
      anchorX = null;
      applyZoom(targetPpy, null, true);
    },
    zoomBy: function (factor) {
      const f = Number(factor);
      if (!isFinite(f) || f <= 0) return;
      targetPpy = clamp(targetPpy * f, MIN_PX_PER_YEAR, MAX_PX_PER_YEAR);
      anchorX = null;
      applyZoom(targetPpy, null, true);
    },
    zoomToFit: zoomToFit,
    setTheme: applyTheme,
    model: model,
    element: refs.root,
    destroy: function () {
      if (destroyed) return;
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (packTimer) clearTimeout(packTimer);
      overlay.destroy();
      refs.root.removeEventListener("wheel", onWheel);
      refs.scroll.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      refs.scroll.removeEventListener("touchstart", onTouchStart);
      refs.scroll.removeEventListener("touchmove", onTouchMove);
      refs.scroll.removeEventListener("touchend", onTouchEnd);
      refs.scroll.removeEventListener("touchcancel", onTouchEnd);
      refs.zoom.removeEventListener("pointerdown", stop);
      refs.zoom.removeEventListener("mousedown", stop);
      if (themeLink && themeLink.parentNode) {
        themeLink.parentNode.removeChild(themeLink);
      }
      container.textContent = "";
      container.classList.remove("markline");
      container.removeAttribute("data-theme");
    }
  };
}

export { parse, finalize } from "./parse.js";
export * from "./scale.js";
