// Height of a context lane (gazetteer review, 2026-12-15): periods are stacked in rows above the row of dots; a lane
// grows with its overlapping periods (up to MAX_AUTO_ROWS), or takes the height you dragged it to. Rows that do not
// fit are hidden and counted ("+N more"). Pure.
export const CTX_H = 56;          // the smallest lane: two rows of periods and the dots
export const ROW = 15;            // one row of periods
export const TOP = 6;             // space above the first row
export const DOTS = 20;           // the row of dots and labels, at the bottom
export const MAX_AUTO_ROWS = 6;
export const MAX_H = CTX_H + 12 * ROW;

/** Periods in rows: the earliest first, each in the first row free `gap` years before it starts. */
export function packPeriods(items, gap = 2) {
  const rows = [];
  const placed = [];
  [...items].sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start)).forEach((it) => {
    let r = rows.findIndex((end) => end + gap <= it.start);
    if (r === -1) { r = rows.length; rows.push(it.end); } else rows[r] = it.end;
    placed.push({ ...it, row: r });
  });
  return { placed, rowCount: rows.length };
}

/** Rows that fit in a lane of height h. */
export const rowsFitting = (h) => Math.max(0, Math.floor((h - TOP - DOTS) / ROW));
/** The height that shows `rows` rows (never below CTX_H). */
export const heightFor = (rows) => Math.max(CTX_H, TOP + rows * ROW + DOTS);
/** A dragged height, kept within bounds and on whole rows. */
export const clampHeight = (h) => heightFor(rowsFitting(Math.min(MAX_H, Math.max(CTX_H, h))));

/**
 * @param {object[]} periods  { id, start, end, … }
 * @param {number|null} chosen a dragged height (null: automatic)
 * @returns {{ height, auto: boolean, placed, shown, hidden }} shown/hidden: the periods drawn and those left out
 */
export function laneLayout(periods, chosen = null) {
  const { placed, rowCount } = packPeriods(periods);
  const height = Number.isFinite(chosen) ? clampHeight(chosen) : heightFor(Math.min(rowCount, MAX_AUTO_ROWS));
  const fit = rowsFitting(height);
  return { height, auto: !Number.isFinite(chosen), placed, shown: placed.filter((p) => p.row < fit), hidden: placed.filter((p) => p.row >= fit) };
}
