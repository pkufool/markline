// Hover tooltip (full text) + click dialog (full text) for lines and sub-events.
// Self-contained: only needs the refs from build(), looks targets up in refs.info.

import { formatRange } from "./render.js";

const TT_DELAY = 80; // ms before the tooltip appears
const DRAG_SLOP = 4; // px of pointer travel that counts as a drag, not a click

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function attachOverlay(refs) {
  const root = refs.root;
  const info = refs.info;

  // ---------- tooltip ----------

  const tt = el("div", "ml-tt");
  const ttDate = el("div", "ml-tt-date");
  const ttName = el("div", "ml-tt-name");
  const ttSub = el("div", "ml-tt-sub");
  tt.appendChild(ttDate);
  tt.appendChild(ttName);
  tt.appendChild(ttSub);
  tt.hidden = true;
  root.appendChild(tt);

  let ttTimer = 0;
  let ttData = null;

  function hideTip() {
    if (ttTimer) {
      clearTimeout(ttTimer);
      ttTimer = 0;
    }
    ttData = null;
    tt.hidden = true;
  }

  function fillTip(data) {
    const isEvent = data.kind === "event";
    const node = isEvent ? data.event : data.line;
    ttDate.textContent = formatRange(node.dateStart, node.dateEnd);
    ttName.innerHTML = node.name || "";
    if (isEvent && data.line) {
      ttSub.innerHTML = "所属：" + (data.line.name || "");
      ttSub.hidden = false;
    } else {
      ttSub.hidden = true;
    }
  }

  // Position at the cursor first (so we can measure), then flip away from the
  // viewport edges. All of this happens before paint — no visible flash.
  function placeTip(x, y) {
    tt.style.left = x + 14 + "px";
    tt.style.top = y + 16 + "px";
    tt.hidden = false;
    const r = tt.getBoundingClientRect();
    let left = x + 14;
    let top = y + 16;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 16;
    if (left < 8) left = 8;
    if (top < 8) top = 8;
    tt.style.left = Math.round(left) + "px";
    tt.style.top = Math.round(top) + "px";
  }

  function showTip(data, x, y) {
    if (ttData === data) {
      placeTip(x, y);
      return;
    }
    hideTip();
    ttData = data;
    fillTip(data);
    ttTimer = setTimeout(function () {
      ttTimer = 0;
      if (ttData === data) placeTip(x, y);
    }, TT_DELAY);
  }

  // ---------- dialog ----------

  const dlg = document.createElement("dialog");
  dlg.className = "ml-dlg";
  const dlgHead = el("div", "ml-dlg-head");
  const dlgKind = el("span", "ml-dlg-kind");
  const dlgX = el("button", "ml-dlg-x", "×");
  dlgX.type = "button";
  dlgX.setAttribute("aria-label", "Close");
  dlgHead.appendChild(dlgKind);
  dlgHead.appendChild(dlgX);
  const dlgBody = el("div", "ml-dlg-body");
  const dlgDate = el("span", "ml-dlg-date");
  const dlgName = el("div", "ml-dlg-name");
  const dlgSub = el("div", "ml-dlg-sub");
  dlgBody.appendChild(dlgDate);
  dlgBody.appendChild(dlgName);
  dlgBody.appendChild(dlgSub);
  dlg.appendChild(dlgHead);
  dlg.appendChild(dlgBody);
  root.appendChild(dlg);

  function openDialog(data) {
    hideTip();
    const isEvent = data.kind === "event";
    const node = isEvent ? data.event : data.line;
    dlgKind.textContent = isEvent ? "子事件" : "条目";
    dlgDate.textContent = formatRange(node.dateStart, node.dateEnd);
    dlgName.innerHTML = node.name || "";
    if (isEvent && data.line) {
      dlgSub.innerHTML =
        "所属条目：" +
        (data.line.date || "") +
        "　" +
        (data.line.name || "");
      dlgSub.hidden = false;
    } else {
      dlgSub.hidden = true;
    }
    if (typeof dlg.showModal === "function") {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
    }
  }

  function closeDialog() {
    if (typeof dlg.close === "function" && dlg.open) dlg.close();
    else dlg.removeAttribute("open");
  }

  // ---------- hit testing ----------

  // Links inside a name must stay clickable, so they never start a tooltip/click.
  function hit(e) {
    const t = e.target;
    if (!t || !t.closest) return null;
    if (t.closest("a")) return null;
    const evEl = t.closest(".ml-ev");
    if (evEl && info.has(evEl)) return info.get(evEl);
    const itemEl = t.closest(".ml-item");
    if (itemEl && info.has(itemEl)) return info.get(itemEl);
    return null;
  }

  // ---------- pointer wiring ----------

  let downData = null;
  let downX = 0;
  let downY = 0;
  let dragged = false;

  function onPointerDown(e) {
    if (e.button != null && e.button !== 0) return;
    downX = e.clientX;
    downY = e.clientY;
    dragged = false;
    downData = hit(e);
    if (downData) hideTip();
  }

  function onPointerMove(e) {
    if (downData) {
      if (
        Math.abs(e.clientX - downX) > DRAG_SLOP ||
        Math.abs(e.clientY - downY) > DRAG_SLOP
      ) {
        dragged = true;
      }
      return;
    }
    if (e.pointerType === "touch") return;
    const data = hit(e);
    if (data) showTip(data, e.clientX, e.clientY);
    else hideTip();
  }

  function onPointerUp(e) {
    const data = downData;
    const wasDrag = dragged;
    downData = null;
    dragged = false;
    if (data && !wasDrag && (e.button == null || e.button === 0)) {
      openDialog(data);
    }
  }

  function onPointerLeave() {
    downData = null;
    dragged = false;
    hideTip();
  }

  function onScroll() {
    hideTip();
  }

  function onDlgClick(e) {
    // click on the backdrop: target is the dialog, coordinates fall outside it
    const r = dlg.getBoundingClientRect();
    const outside =
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom;
    if (outside) closeDialog();
  }

  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerleave", onPointerLeave);
  // pointerup on window: a press that starts inside and ends outside must not
  // leave `downData` dangling (it would swallow every later tooltip).
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerLeave);
  refs.scroll.addEventListener("scroll", onScroll, { passive: true });
  dlgX.addEventListener("click", closeDialog);
  dlg.addEventListener("click", onDlgClick);

  return {
    hide: hideTip,
    open: openDialog,
    close: closeDialog,
    destroy: function () {
      hideTip();
      closeDialog();
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerLeave);
      refs.scroll.removeEventListener("scroll", onScroll);
      dlgX.removeEventListener("click", closeDialog);
      dlg.removeEventListener("click", onDlgClick);
      if (tt.parentNode) tt.parentNode.removeChild(tt);
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
    }
  };
}
