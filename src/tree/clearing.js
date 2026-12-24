/*
 * Where the trees of the forest stand: the focus person's in the middle, each other as near as it fits to those it is
 * joined to. Crowns never touch. Pure, and the same forest every time.
 */
import { randomOf, GOLDEN } from "./grow.js";

export const ROOM = 3;   // between two crowns

/** The lie of the land: gentle rises, level around the middle. */
export function land(x, z) {
  const d = Math.hypot(x, z), k = Math.min(1, Math.max(0, (d - 8) / 40));
  return k * (0.9 * Math.sin(x * 0.045 + 0.7) * Math.cos(z * 0.052 - 0.4) + 0.45 * Math.sin(x * 0.11 + z * 0.07));
}

/**
 * @param {{ id: string, side: number, joined: Map<string, number> }[]} trees  side: how far the crown reaches
 * @param {string} homeId
 * @returns {{ places: Map<string, [number, number, number]>, reach: number }}  reach: from the middle to the furthest leaf
 */
export function placeTrees(trees, homeId) {
  const byId = new Map(trees.map((t) => [t.id, t])), places = new Map(), order = [homeId], seen = new Set(order);
  const near = (t) => [...t.joined].filter(([id]) => byId.has(id)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const id of order) for (const [o] of near(byId.get(id))) if (!seen.has(o)) { seen.add(o); order.push(o); }
  for (const t of trees) if (!seen.has(t.id)) order.push(t.id);
  // who stands near a point, through a coarse grid
  const cell = 2 * Math.max(...trees.map((t) => t.side)) + ROOM, grid = new Map(), key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  const free = (x, z, side) => {
    const a = Math.floor(x / cell), b = Math.floor(z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(`${a + i},${b + j}`) ?? []) if (Math.hypot(x - o.x, z - o.z) < side + o.side + ROOM) return false;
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
      const consider = (x, z) => { const w = worth(x, z); if (w < least && free(x, z, t.side)) { least = w; best = [x, z]; } };
      for (const [o] of kin) { const p = places.get(o), d = byId.get(o).side + t.side + ROOM + 0.01; for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 20; i++) { const a = turn + (i / 20) * Math.PI * 2; consider(p[0] + Math.cos(a) * (d + ring * t.side), p[2] + Math.sin(a) * (d + ring * t.side)); } }
      const from = kin.length ? places.get(kin[0][0]) : [0, 0, 0];
      for (let i = 1; !best; i++) { const r = Math.sqrt(i) * (t.side + ROOM) * 0.6, a = turn + i * GOLDEN; consider(from[0] + Math.cos(a) * r, from[2] + Math.sin(a) * r); }
    }
    places.set(id, [best[0], land(best[0], best[1]), best[1]]);
    const k = key(best[0], best[1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push({ x: best[0], z: best[1], side: t.side });
    reach = Math.max(reach, Math.hypot(best[0], best[1]) + t.side);
  }
  return { places, reach };
}
