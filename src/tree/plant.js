/*
 * The shapes of a whole forest, one tree at a time so that the page stays awake. Trees far away are grown from their
 * nearest FAR people; the one somebody stands at is grown in full by the page (family.js, grow.js). Pure.
 */
import { forestFamily } from "./family.js";
import { growTree } from "./grow.js";
import { foliage } from "./foliage.js";
import { placeTrees } from "./clearing.js";

export const FAR = 90;
const SPREAD = 1.75;   // how much further a crown reaches once everybody is on it
const pause = () => new Promise((r) => setTimeout(r));

/**
 * @param {ReturnType<import("./forest.js").buildForest>} forest
 * @param {{ leaves?: number, stopped?: () => boolean }} opts  leaves: for all the far trees together
 * @returns {Promise<null | { trees: { id, pos, tree, leaves, twigs }[], places: Map, reach: number }>}  null when stopped
 */
export async function plantForest(forest, { leaves = 60000, stopped = () => false } = {}) {
  const all = [...forest.trees.values()], out = [], each = Math.max(140, Math.min(5200, Math.round(leaves / all.length)));
  let t0 = performance.now();
  for (const t of all) {
    const tree = growTree(forestFamily(forest, t.id, { limit: FAR })), full = t.members.size <= FAR;
    // a sapling needs fewer leaves; a wide crown shows only its thicker twigs from afar
    const f = foliage(tree, Math.min(each, 1900 + tree.spots.length * 100));
    out.push({ id: t.id, tree, leaves: f.leaves, twigs: f.twigs.filter((x) => x.r[0] > 0.05), side: tree.size.side * (full ? 1 : Math.min(SPREAD, (Math.min(300, t.members.size) / FAR) ** 0.5)), joined: t.joined, group: t.group });
    if (performance.now() - t0 > 25) { await pause(); if (stopped()) return null; t0 = performance.now(); }
  }
  const { places, reach } = placeTrees(out, forest.homeId);
  return { places, reach, trees: out.map(({ joined, group, ...t }) => ({ ...t, pos: places.get(t.id) })) };   // eslint-disable-line no-unused-vars
}
