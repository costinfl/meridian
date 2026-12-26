// A work joined into another (one list of sources, 2026-12-26) stays stored, marked `joinedIntoId`: whatever still
// names it finds the work it became. `byId`: Map id → work.
export function followJoined(byId, id) {
  let cur = byId.get(id) ?? null;
  for (const seen = new Set(); cur?.joinedIntoId && byId.has(cur.joinedIntoId) && !seen.has(cur.id);) { seen.add(cur.id); cur = byId.get(cur.joinedIntoId); }
  return cur;
}
