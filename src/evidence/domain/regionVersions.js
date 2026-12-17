// A region's versions (correct a record's box, 2026-12-17): a wrong box is fixed by a new region that supersedes the
// old one, so citations keep the box that was actually read; readers follow the chain to the newest box. Pure.

/**
 * The newest version of a region inside a map of regions (id → region), and the earlier versions, oldest first.
 * @returns {{ region: object|null, history: object[] }} region null when the id is unknown
 */
export const latestRegion = (regionsById, id) => regionResolver(regionsById)(id);

/** A resolver for many lookups over the same map: id → { region, history }. */
export function regionResolver(regionsById) {
  const next = new Map();
  for (const r of regionsById.values()) if (r.supersedesId) next.set(r.supersedesId, r);
  return (id) => {
    let cur = regionsById.get(id) ?? null;
    if (!cur) return { region: null, history: [] };
    const seen = new Set([cur.id]);
    while (next.has(cur.id) && !seen.has(next.get(cur.id).id)) { cur = next.get(cur.id); seen.add(cur.id); }
    const history = [];
    let back = cur.supersedesId ? regionsById.get(cur.supersedesId) : null;
    while (back && !history.includes(back)) { history.unshift(back); back = back.supersedesId ? regionsById.get(back.supersedesId) : null; }
    return { region: cur, history };
  };
}
