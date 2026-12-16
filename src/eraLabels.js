// Era labels in their own row above the context lanes (reviewer's choice, 2026-12-16): before, they sat in the board's
// background, under the lanes, so a context item over a label took its click. A label sits at its era's start, or at
// the left edge while the era began before the view; labels that would overlap go to the next row.

export const ERA_ROW_H = 16;
const GAP = 6;

/** A label's width in px, roughly (8.5px uppercase Archivo with letter spacing, plus padding). */
export const eraLabelWidth = (label) => 12 + String(label ?? "").length * 6.4;

/**
 * Place the labels of the eras in view: [{ era, left, width, row }] and the number of rows (at least 1).
 * `items` are eras with board positions x0 / x1 (years); `xOf(year)` gives px in the track; `trackW` its width.
 */
export function layoutEraLabels(items, xOf, trackW) {
  const shown = items
    .map((era) => ({ era, from: xOf(era.x0), to: xOf(era.x1) }))
    .filter(({ from, to }) => to > 0 && from < trackW)
    .sort((a, b) => a.from - b.from);
  const rowEnds = [];
  const placed = shown.map(({ era, from }) => {
    const width = eraLabelWidth(era.label);
    const start = Math.max(0, from);          // at the band's start, or at the view's left edge
    let row = rowEnds.findIndex((end) => end + GAP <= start);
    if (row === -1) { row = rowEnds.length; rowEnds.push(0); }
    rowEnds[row] = start + width;
    return { era, left: start, width, row };
  });
  return { labels: placed, rows: Math.max(1, rowEnds.length) };
}
