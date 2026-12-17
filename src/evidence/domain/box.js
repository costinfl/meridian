import { invalid } from "./errors.js";

// Invariant I4: region boxes are normalised to 0-1 in the UNROTATED page image.
// Processor-specific coordinates are converted once, on import; originals stay in the raw output.

const inUnit = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/** Validate and return a plain { x0, y0, x1, y1 } with 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1. */
export function normalizedBox(box) {
  if (!box || typeof box !== "object") throw invalid("box is required");
  const { x0, y0, x1, y1 } = box;
  for (const [k, v] of Object.entries({ x0, y0, x1, y1 })) {
    if (!inUnit(v)) throw invalid(`box.${k} must be a number between 0 and 1`);
  }
  if (!(x0 < x1)) throw invalid("box requires x0 < x1");
  if (!(y0 < y1)) throw invalid("box requires y0 < y1");
  return { x0, y0, x1, y1 };
}

/** Optional polygon: at least 3 points, each [x, y] within 0-1. */
export function normalizedPolygon(points) {
  if (points == null) return null;
  if (!Array.isArray(points) || points.length < 3) throw invalid("polygon needs at least 3 points");
  return points.map((p, i) => {
    if (!Array.isArray(p) || p.length !== 2 || !inUnit(p[0]) || !inUnit(p[1])) throw invalid(`polygon point ${i} must be [x, y] within 0-1`);
    return [p[0], p[1]];
  });
}

export const WHOLE_PAGE_BOX = Object.freeze({ x0: 0, y0: 0, x1: 1, y1: 1 });

/** Convert a pixel rectangle {x, y, w, h} measured on the unrotated page image (width x height) to a normalised box. */
export function boxFromPixels({ x, y, w, h }, width, height) {
  if (!(width > 0) || !(height > 0)) throw invalid("page width and height must be positive");
  return normalizedBox({ x0: x / width, y0: y / height, x1: (x + w) / width, y1: (y + h) / height });
}

export function boxContains(outer, inner, eps = 1e-9) {
  return inner.x0 >= outer.x0 - eps && inner.y0 >= outer.y0 - eps && inner.x1 <= outer.x1 + eps && inner.y1 <= outer.y1 + eps;
}

/**
 * A box inside `from`, carried along when `from` becomes `to` (record boxes follow a corrected box, 2026-12-17): it
 * keeps its place relative to `from`, so a move moves it and a resize stretches it. The result lies inside `to`.
 */
export function followBox(inner, from, to) {
  const w = from.x1 - from.x0, h = from.y1 - from.y0;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const x = (v) => clamp(to.x0 + ((v - from.x0) / w) * (to.x1 - to.x0), to.x0, to.x1);
  const y = (v) => clamp(to.y0 + ((v - from.y0) / h) * (to.y1 - to.y0), to.y0, to.y1);
  return { x0: x(inner.x0), y0: y(inner.y0), x1: x(inner.x1), y1: y(inner.y1) };
}

/** The smallest box holding both, kept on the page. */
export function unionBox(a, b) {
  return { x0: Math.max(0, Math.min(a.x0, b.x0)), y0: Math.max(0, Math.min(a.y0, b.y0)), x1: Math.min(1, Math.max(a.x1, b.x1)), y1: Math.min(1, Math.max(a.y1, b.y1)) };
}

/*
 * Page orientation. `page.rotation` (0, 90, 180, 270; clockwise) says how to TURN the stored page to read it; boxes
 * stay on the unrotated page (I4). These map 0-1 coordinates between the unrotated page (x, y) and the page as
 * turned (u, v). Clockwise by 90: the top-left corner goes to the top-right.
 */
const turns = (rotation) => ((((Number(rotation) || 0) % 360) + 360) % 360);

/** Unrotated (x, y) -> turned (u, v). */
export function rotatePoint(x, y, rotation) {
  switch (turns(rotation)) {
    case 90: return [1 - y, x];
    case 180: return [1 - x, 1 - y];
    case 270: return [y, 1 - x];
    default: return [x, y];
  }
}

/** Turned (u, v) -> unrotated (x, y). */
export function unrotatePoint(u, v, rotation) {
  switch (turns(rotation)) {
    case 90: return [v, 1 - u];
    case 180: return [1 - u, 1 - v];
    case 270: return [1 - v, u];
    default: return [u, v];
  }
}

const boxOfPoints = ([a, b], [c, d]) => ({ x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) });

/** A box on the unrotated page, as it lies on the turned page. */
export const rotateBox = (box, rotation) => boxOfPoints(rotatePoint(box.x0, box.y0, rotation), rotatePoint(box.x1, box.y1, rotation));
/** A box on the turned page, as it lies on the unrotated page. */
export const unrotateBox = (box, rotation) => boxOfPoints(unrotatePoint(box.x0, box.y0, rotation), unrotatePoint(box.x1, box.y1, rotation));
/** Width and height of the page as turned. */
export const rotatedSize = (width, height, rotation) => (turns(rotation) % 180 === 90 ? { width: height, height: width } : { width, height });
