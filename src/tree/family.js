/*
 * Who is on the 3D family tree (feature review, round 2, 2026-12-22): the ancestors of one person (roots), their
 * descendants (branches), the spouses of both, and the person's brothers and sisters (stems). Everybody has one place,
 * at the first line that reaches them, nearest generations first; a second line to somebody already placed (cousins
 * who married, the mother in a step-parent's family) is an extra link. Pure and read-only.
 */
import { parentLinks } from "../graph/kinship.js";

export const TREE_LIMIT = 300;
const birthOf = (p) => p?.birth?.year ?? Infinity;

/**
 * A family of the forest (2026-12-24): from its oldest known ancestor, all descendants and everybody's partners.
 * @param {ReturnType<import("./forest.js").buildForest>} forest
 * @param {{ limit?: number, open?: Set<string>, must?: Set<string> }} opts  must: people drawn also over the limit
 */
export function forestFamily(forest, treeId, { limit, open, must } = {}) {
  const { kin } = forest, { blood } = forest.trees.get(treeId);
  return treeFamily([...kin.byId.values()], treeId, { limit, open, must, down: { kin, blood } });
}

/**
 * @param {object[]} people
 * @param {string} focusId
 * @param {{ limit?: number, open?: Set<string> }} opts  `open`: people whose hidden relatives were asked for
 * @returns {{ focusId, nodes: Map<string, { id, gen, kind: "focus"|"root"|"branch"|"stem"|"spouse", from: string|null, adoptive: boolean, line: number }>,
 *   extra: { from, to, adoptive, kind: "root"|"branch"|"couple" }[], more: Map<string, number> }}
 *   must, down: see forestFamily; gen: 0 the focus, 1 children, -1 parents (a spouse has their partner's); from: the neighbour towards the focus;
 *   line: the family line, for its colour; more: how many relatives of this person are not drawn
 */
export function treeFamily(people, focusId, { limit = TREE_LIMIT, open = new Set(), must = new Set(), down: only = null } = {}) {
  const byId = only?.kin.byId ?? new Map((people ?? []).map((p) => [p.id, p]));
  const nodes = new Map(), extra = [], more = new Map();
  if (!byId.has(focusId)) return { focusId: null, nodes, extra, more };
  const kids = new Map();
  for (const c of only ? [...only.blood].map((id) => byId.get(id)) : byId.values()) for (const l of parentLinks(c)) { if (!kids.has(l.id)) kids.set(l.id, []); kids.get(l.id).push({ id: c.id, adoptive: l.adoptive }); }
  for (const list of kids.values()) list.sort((a, b) => birthOf(byId.get(a.id)) - birthOf(byId.get(b.id)) || (a.id < b.id ? -1 : 1));

  const seen = new Set();   // links already drawn, whichever end reached them
  const link = (from, to, adoptive, kind) => { const k = [from, to].sort().join("|"); if (seen.has(k)) return; seen.add(k); extra.push({ from, to, adoptive, kind }); };
  const place = (id, node, asked) => {
    if (nodes.size >= limit && !asked && !must.has(id)) return false;
    nodes.set(id, { id, ...node });
    if (node.from) seen.add([node.from, id].sort().join("|"));
    return true;
  };
  const hide = (id) => more.set(id, (more.get(id) ?? 0) + 1);
  const spousesOf = (id) => {
    const me = nodes.get(id);
    for (const s of only ? only.kin.partners(id) : byId.get(id).spouseIds ?? []) {
      if (!byId.has(s) || only?.blood.has(s) && !nodes.has(s)) continue;   // a cousin gets their own place, by descent
      if (nodes.has(s)) { if (nodes.get(s).from !== id && me.from !== s) link(id, s, false, "couple"); }
      else if (!place(s, { gen: me.gen, kind: "spouse", from: id, adoptive: false, line: me.line }, open.has(id))) hide(id);
    }
  };

  place(focusId, { gen: 0, kind: "focus", from: null, adoptive: false, line: 0 }, true);
  let up = only ? [] : [focusId], down = [focusId], lines = 0;
  for (let gen = 1; up.length || down.length; gen++) {
    const nextUp = [], nextDown = [];
    for (const id of up) for (const l of parentLinks(byId.get(id))) {
      if (!byId.has(l.id)) continue;
      if (nodes.has(l.id)) { link(l.id, id, l.adoptive, "root"); continue; }
      // each parent of the focus starts a line of their own
      if (place(l.id, { gen: -gen, kind: "root", from: id, adoptive: l.adoptive, line: gen === 1 ? ++lines : nodes.get(id).line }, open.has(id))) nextUp.push(l.id); else hide(id);
    }
    for (const id of down) for (const c of kids.get(id) ?? []) {
      if (nodes.has(c.id)) { link(id, c.id, c.adoptive, "branch"); continue; }
      if (place(c.id, { gen, kind: "branch", from: id, adoptive: c.adoptive, line: 0 }, open.has(id))) nextDown.push(c.id); else hide(id);
    }
    // brothers and sisters: the other children of the parents (half ones too), before the generations further away
    if (gen === 1) for (const id of nextUp) for (const c of kids.get(id) ?? []) {
      if (nodes.has(c.id)) continue;
      if (!place(c.id, { gen: 0, kind: "stem", from: id, adoptive: c.adoptive, line: nodes.get(id).line }, open.has(id))) hide(id);
    }
    if (gen === 1) spousesOf(focusId);
    for (const id of [...nextDown, ...nextUp]) spousesOf(id);
    up = nextUp; down = nextDown;
  }
  return { focusId, nodes, extra, more };
}

/** The people between somebody on the tree and the focus, both included. */
export function pathToFocus(family, id) {
  const out = [];
  for (let n = family.nodes.get(id); n; n = family.nodes.get(n.from)) out.push(n.id);
  return out;
}
