import React, { useRef, useState } from "react";
import { C } from "../../theme.js";
import { unrotatePoint, boxContains } from "../../evidence/index.js";

// Regions drawn over the page image (P6.T2). Boxes are 0-1 on the unrotated page image (I4), so the overlay maps
// pointer positions straight to fractions of its own size. On a page shown turned (`rotation`), the overlay is turned
// with the page, so the pointer's position on the screen is turned back onto the page. Drag to draw when `drawing`; click a region to select it.

const MIN_SIZE = 0.01; // ignore accidental clicks: a box must be at least 1% of the page in both directions
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const round = (v) => Math.round(v * 1e5) / 1e5;

/** Box from two pointer positions given as fractions. Null if too small. */
export function boxFromDrag(a, b) {
  const box = { x0: round(clamp01(Math.min(a.x, b.x))), y0: round(clamp01(Math.min(a.y, b.y))), x1: round(clamp01(Math.max(a.x, b.x))), y1: round(clamp01(Math.max(a.y, b.y))) };
  return box.x1 - box.x0 >= MIN_SIZE && box.y1 - box.y0 >= MIN_SIZE ? box : null;
}

/**
 * A box adjusted by one of its handles (correct a record's box, 2026-12-17): "n", "s", "e", "w", the corners ("nw",
 * "ne", "sw", "se") or "move", dragged from point `from` to `to` (fractions of the unrotated page). Edges stop at the
 * page and keep at least 1% between them; a moved box keeps its size inside the page.
 */
export function adjustBox(box, handle, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (handle === "move") {
    const w = box.x1 - box.x0, h = box.y1 - box.y0;
    const x0 = Math.max(0, Math.min(1 - w, box.x0 + dx)), y0 = Math.max(0, Math.min(1 - h, box.y0 + dy));
    return { x0: round(x0), y0: round(y0), x1: round(x0 + w), y1: round(y0 + h) };
  }
  const b = { ...box };
  if (handle.includes("w")) b.x0 = Math.max(0, Math.min(box.x1 - MIN_SIZE, box.x0 + dx));
  if (handle.includes("e")) b.x1 = Math.min(1, Math.max(box.x0 + MIN_SIZE, box.x1 + dx));
  if (handle.includes("n")) b.y0 = Math.max(0, Math.min(box.y1 - MIN_SIZE, box.y0 + dy));
  if (handle.includes("s")) b.y1 = Math.min(1, Math.max(box.y0 + MIN_SIZE, box.y1 + dy));
  return { x0: round(b.x0), y0: round(b.y0), x1: round(b.x1), y1: round(b.y1) };
}
const HANDLES = [["nw", 0, 0], ["n", 0.5, 0], ["ne", 1, 0], ["e", 1, 0.5], ["se", 1, 1], ["s", 0.5, 1], ["sw", 0, 1], ["w", 0, 0.5]];

/**
 * adjusting: { id, box } while a box is being adjusted (its handles shown, the saved outline dashed); onAdjust(box)
 * as the handles move. ghostBoxes: earlier versions of a corrected box, drawn dashed. adjusting.inner: the ids of the
 * record boxes inside the box being adjusted, outlined dotted while it changes (red where the new edge cuts them).
 * @param {{ regions: {id, box, label, kind}[], selectedId?: string, drawing: boolean, onDraw: (box) => void, onSelect: (id) => void, highlightIds?: Set<string> }} props
 */
export default function RegionOverlay({ regions, selectedId, drawing, onDraw, onSelect, highlightIds, rotation = 0, adjusting = null, onAdjust = null, ghostBoxes = [] }) {
  const ref = useRef(null);
  const [drag, setDrag] = useState(null); // { a, b }
  const [grab, setGrab] = useState(null);  // { handle, from, box } while a handle of the adjusted box is dragged
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();   // on a turned page: the turned rectangle on the screen
    const [x, y] = unrotatePoint(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height), rotation);
    return { x, y };
  };
  const startGrab = (handle) => (e) => {
    e.preventDefault(); e.stopPropagation();
    ref.current.setPointerCapture?.(e.pointerId);
    setGrab({ handle, from: pos(e), box: adjusting.box });
  };
  const down = (e) => { if (!drawing) return; e.preventDefault(); ref.current.setPointerCapture?.(e.pointerId); const p = pos(e); setDrag({ a: p, b: p }); };
  const move = (e) => {
    if (grab) { onAdjust?.(adjustBox(grab.box, grab.handle, grab.from, pos(e))); return; }
    if (drag) setDrag({ ...drag, b: pos(e) });
  };
  const up = (e) => {
    if (grab) { onAdjust?.(adjustBox(grab.box, grab.handle, grab.from, pos(e))); setGrab(null); return; }
    if (!drag) return;
    const box = boxFromDrag(drag.a, pos(e));
    setDrag(null);
    if (box) onDraw(box);
  };
  const live = drag && boxFromDrag(drag.a, drag.b);
  const rect = (b) => ({ position: "absolute", left: `${b.x0 * 100}%`, top: `${b.y0 * 100}%`, width: `${(b.x1 - b.x0) * 100}%`, height: `${(b.y1 - b.y0) * 100}%` });

  return (
    <div ref={ref} data-testid="region-overlay" onPointerDown={down} onPointerMove={move} onPointerUp={up}
      style={{ position: "absolute", inset: 0, cursor: drawing ? "crosshair" : "default", touchAction: drawing ? "none" : "auto" }}>
      {regions.filter((r) => r.kind !== "page").map((r) => {
        const on = r.id === selectedId, hi = highlightIds?.has(r.id);
        if (adjusting && r.id === adjusting.id) return <div key={r.id} data-testid="region-saved" style={{ ...rect(r.box), border: `2px dashed ${C.slate}`, boxSizing: "border-box", pointerEvents: "none" }} />;
        const inner = adjusting?.inner?.includes(r.id), cut = inner && !boxContains(adjusting.box, r.box);
        return (
          <div key={r.id} data-testid="region-box" title={cut ? `${r.label || r.kind}: the new box cuts through it` : r.label || r.kind}
            data-inner={inner ? (cut ? "cut" : "inside") : undefined}
            onPointerDown={(e) => { if (!drawing) { e.stopPropagation(); onSelect(r.id); } }}
            style={{ ...rect(r.box), border: inner ? `2px dotted ${cut ? C.focus : C.rel[2]}` : `2px solid ${on ? C.focus : hi ? C.rel[2] : C.slate}`, background: on ? "rgba(138,48,51,.10)" : "rgba(84,101,108,.06)", boxSizing: "border-box", cursor: drawing ? "crosshair" : "pointer", pointerEvents: drawing ? "none" : "auto" }} />
        );
      })}
      {ghostBoxes.map((g) => <div key={g.id} data-testid="region-ghost" title="An earlier version of this box" style={{ ...rect(g.box), border: `1.5px dashed ${C.inkSoft}`, boxSizing: "border-box", pointerEvents: "none" }} />)}
      {adjusting && (
        <div data-testid="region-adjust" onPointerDown={startGrab("move")} title="Drag to move the box; drag a handle to change an edge"
          style={{ ...rect(adjusting.box), border: `2px solid ${C.focus}`, background: "rgba(138,48,51,.08)", boxSizing: "border-box", cursor: "move", touchAction: "none" }}>
          {HANDLES.map(([h, fx, fy]) => (
            <div key={h} data-testid={`handle-${h}`} onPointerDown={startGrab(h)}
              style={{ position: "absolute", left: `calc(${fx * 100}% - 6px)`, top: `calc(${fy * 100}% - 6px)`, width: 12, height: 12, background: "#fff", border: `2px solid ${C.focus}`, boxSizing: "border-box", cursor: "pointer", touchAction: "none" }} />
          ))}
        </div>
      )}
      {live && <div data-testid="region-drawing" style={{ ...rect(live), border: `2px dashed ${C.focus}`, boxSizing: "border-box" }} />}
    </div>
  );
}
