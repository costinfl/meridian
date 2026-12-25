/*
 * Where the trees of the forest stand: the focus person's in the middle, each other as near as it fits to those it is
 * joined to. Families with no known link to them stand beyond a gap, at the edge of the meadow, each set of them
 * together. Crowns never touch. Pure, and the same forest every time.
 */
import { randomOf, GOLDEN } from "./grow.js";

export const ROOM = 3;   // between two crowns
export const GAP = 12;   // between the linked families and the others, and between sets of families

/** The lie of the land: gentle rises, level around the middle. */
export function land(x, z) {
  const d = Math.hypot(x, z), k = Math.min(1, Math.max(0, (d - 8) / 40));
  return k * (0.9 * Math.sin(x * 0.045 + 0.7) * Math.cos(z * 0.052 - 0.4) + 0.45 * Math.sin(x * 0.11 + z * 0.07));
}

/**
 * @param {{ id: string, side: number, joined: Map<string, number>, group?: number }[]} trees  side: how far the crown reaches; group: forest.js
 * @param {string} homeId
 * @returns {{ places: Map<string, [number, number, number]>, reach: number }}  reach: from the middle to the furthest leaf
 */
export function placeTrees(trees, homeId) {
  const byId = new Map(trees.map((t) => [t.id, t])), places = new Map(), order = [homeId], seen = new Set(order);
  const near = (t) => [...t.joined].filter(([id]) => byId.has(id)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const id of order) for (const [o] of near(byId.get(id))) if (!seen.has(o)) { seen.add(o); order.push(o); }
  const groupOf = (t) => t.group ?? 0;
  for (const t of [...trees].sort((a, b) => groupOf(a) - groupOf(b))) if (!seen.has(t.id)) { const from = order.length; seen.add(t.id); order.push(t.id); for (let i = from; i < order.length; i++) for (const [o] of near(byId.get(order[i]))) if (!seen.has(o)) { seen.add(o); order.push(o); } }
  // who stands near a point, through a coarse grid
  const cell = 2 * Math.max(...trees.map((t) => t.side)) + GAP, grid = new Map(), key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  let core = 0;   // how far the linked families reach
  const free = (x, z, { side, group = 0 }) => {
    if (group && Math.hypot(x, z) < core + GAP + side) return false;
    const a = Math.floor(x / cell), b = Math.floor(z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(`${a + i},${b + j}`) ?? []) if (Math.hypot(x - o.x, z - o.z) < side + o.side + (o.group === group ? ROOM : GAP)) return false;
    return true;
  };
  let reach = 0;
  for (const id of order) {
    const t = byId.get(id);
    let best = id === homeId ? [0, 0] : null;
    if (!best) {
      const kin = near(t).filter(([o]) => places.has(o)).slice(0, 8), turn = randomOf(id)() * Math.PI * 2;
      const worth = (x, z) => kin.reduce((s, [o, n]) => { const p = places.get(o); return s + Math.min(6, n) * Math.hypot(x - p[0], z - p[2]); }, 0) / Math.max(1, kin.reduce((s, [, n]) => s + Math.min(6, n), 0)) + 0.6 * Math.hypot(x, z);
      let least = Infinity;
      const consider = (x, z) => { const w = worth(x, z); if (w < least && free(x, z, t)) { least = w; best = [x, z]; } };
      for (const [o] of kin) { const p = places.get(o), d = byId.get(o).side + t.side + ROOM + 0.01; for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 20; i++) { const a = turn + (i / 20) * Math.PI * 2; consider(p[0] + Math.cos(a) * (d + ring * t.side), p[2] + Math.sin(a) * (d + ring * t.side)); } }
      if (!kin.length && t.group) for (let r = core + GAP + t.side + 0.01; !best; r += t.side + ROOM) for (let i = 0; i < 24 && !best; i++) { const a = t.group * GOLDEN + (i / 24) * Math.PI * 2; consider(Math.cos(a) * r, Math.sin(a) * r); }
      const from = kin.length ? places.get(kin[0][0]) : [0, 0, 0];
      for (let i = 1; !best; i++) { const r = Math.sqrt(i) * (t.side + ROOM) * 0.6, a = turn + i * GOLDEN; consider(from[0] + Math.cos(a) * r, from[2] + Math.sin(a) * r); }
    }
    places.set(id, [best[0], land(best[0], best[1]), best[1]]);
    const k = key(best[0], best[1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push({ x: best[0], z: best[1], side: t.side, group: t.group ?? 0 });
    reach = Math.max(reach, Math.hypot(best[0], best[1]) + t.side);
    if (!t.group) core = reach;
  }
  return { places, reach };
}
