/*
 * The forest of the extended family (2026-12-24): one tree for each family joined to somebody by birth, marriage,
 * partnership or adoption. A tree grows from an oldest known ancestor (no parent entered) and carries all their
 * descendants, through sons and daughters, with everybody's partners; so the same person can stand on several.
 * Families with no known link to that person have their trees too, apart from the others (2026-12-25).
 * Pure and read-only.
 */
import { parentLinks } from "../graph/kinship.js";
import { displayName } from "../models/project.js";
import { givenOf, surnameOf } from "./names.js";

const yearOf = (p) => p?.birth?.year ?? Infinity;
const older = (a, b) => yearOf(a) - yearOf(b) || (a.id < b.id ? -1 : 1);

/** Everybody's parents (birth first), children and partners. Partners: spouses, and whoever has a child with them. */
export function kinOf(people) {
  const byId = new Map((people ?? []).map((p) => [p.id, p])), kids = new Map(), partners = new Map(), parents = new Map();
  const put = (map, a, b) => { if (a === b || !byId.has(a) || !byId.has(b)) return; if (!map.has(a)) map.set(a, new Set()); map.get(a).add(b); };
  for (const p of byId.values()) {
    const links = parentLinks(p).filter((l) => byId.has(l.id) && l.id !== p.id);
    parents.set(p.id, links);
    for (const l of links) put(kids, l.id, p.id);
    for (const s of p.spouseIds ?? []) { put(partners, p.id, s); put(partners, s, p.id); }
    for (const set of [p, p.adoptiveParents]) if (set?.fatherId && set?.motherId) { put(partners, set.fatherId, set.motherId); put(partners, set.motherId, set.fatherId); }
  }
  return { byId, parents, kids: (id) => [...(kids.get(id) ?? [])], partners: (id) => [...(partners.get(id) ?? [])] };
}

/**
 * @param {object[]} people
 * @param {string} focusId  the families joined to this person are the forest's middle; the others stand apart
 * @returns {null | { trees: Map<string, { id, founderId, surname: string|null, name: string, title: string, blood: Set<string>, members: Set<string>, joined: Map<string, number>, group: number }>,
 *   homeId: string, own: Map<string, string>, people: Set<string>, linked: Set<string>, kin, treesOf(id): string[], jumpFrom(treeId, id): string|null }}
 *   a tree's id is its founder's; blood: founder and descendants; members: with their partners; joined: other trees and
 *   how many people they share; group: 0 for the families linked to the focus person, 1, 2… for each set of families
 *   with no known link to them, the largest first; people: everybody on a tree (somebody without any relative has none);
 *   linked: those joined to the focus person; own: the tree of somebody's own family; treesOf: every tree they stand on, their own
 *   first; jumpFrom: the family tree that somebody on this one belongs to by birth (or adoption), when it is another
 */
export function buildForest(people, focusId) {
  const kin = kinOf(people), { byId, parents } = kin;
  if (!byId.has(focusId)) return null;
  const joinedTo = (start) => { const out = new Set([start]); for (const id of out) for (const o of [...parents.get(id).map((l) => l.id), ...kin.kids(id), ...kin.partners(id)]) out.add(o); return out; };
  const linked = joinedTo(focusId), everybody = new Set(linked), group = new Map(), others = [];
  for (const id of byId.keys()) if (!everybody.has(id)) { const g = joinedTo(id); if (g.size > 1) { others.push(g); for (const x of g) everybody.add(x); } }
  [linked, ...others.sort((a, b) => b.size - a.size)].forEach((g, i) => { for (const x of g) group.set(x, i); });

  const under = (id) => { const out = new Set([id]); for (const x of out) for (const c of kin.kids(x)) out.add(c); return out; };
  const blood = new Map(), bloodOf = (id) => { if (!blood.has(id)) blood.set(id, under(id)); return blood.get(id); };
  const first = (id) => !parents.get(id).length;
  const heads = [...everybody].filter(first), stands = new Map();   // stands: a founder without a tree → the partner whose tree they are on
  // Somebody without parents stands with their partners when all their descendants are on the partners' trees. But a
  // father hands on his surname, so he always has a tree of his own; of two others without parents the man's name stays.
  const father = (id) => kin.kids(id).some((c) => parents.get(c).some((l) => l.id === id && l.role === "father"));
  const man = (id) => byId.get(id).sex === "M" || (byId.get(id).sex !== "F" && father(id));
  const before = (a, b) => (man(a) !== man(b) ? man(a) : older(byId.get(a), byId.get(b)) < 0);
  for (const id of heads) {
    const beside = kin.partners(id).filter((q) => (first(q) ? before(q, id) : !father(id) && !(id === focusId && man(id))));
    if (beside.length && [...bloodOf(id)].every((x) => x === id || beside.some((q) => bloodOf(q).has(x)))) stands.set(id, beside.sort((x, y) => bloodOf(y).size - bloodOf(x).size)[0]);
  }
  const founders = heads.filter((id) => !stands.has(id));

  const trees = new Map(), covered = new Set();
  const plant = (id) => {
    const b = bloodOf(id), members = new Set(b);
    for (const x of b) for (const s of kin.partners(x)) members.add(s);
    trees.set(id, { id, founderId: id, blood: b, members, joined: new Map(), group: group.get(id) });
    for (const x of members) covered.add(x);
  };
  founders.forEach(plant);
  // somebody left over: the earlier partner of someone who married in, or a loop in the data
  for (const p of [...everybody].map((id) => byId.get(id)).sort(older)) if (!covered.has(p.id)) { stands.delete(p.id); plant(p.id); }

  const holding = new Map();
  for (const t of trees.values()) for (const id of t.members) { if (!holding.has(id)) holding.set(id, []); holding.get(id).push(t.id); }
  // the family somebody belongs to: up through the fathers, through the mother where no father is known
  const own = new Map();
  const climb = (start, seen = new Set()) => {
    for (let id = start; id && !seen.has(id);) {
      if (trees.has(id)) return id;
      seen.add(id);
      const up = parents.get(id), born = up.filter((l) => !l.adoptive), from = born.length ? born : up;
      id = (from.find((l) => l.role === "father") ?? from[0])?.id ?? stands.get(id);
    }
    return null;
  };
  for (const id of everybody) { const t = climb(id); own.set(id, t && trees.get(t).members.has(id) ? t : holding.get(id)[0]); }
  const adopted = (id) => { const up = parents.get(id); return up.some((l) => !l.adoptive) ? up.filter((l) => l.adoptive).map((l) => own.get(l.id)) : []; };

  // names: the founder's surname; where two families have the same, who each comes from
  const same = new Map();
  for (const t of trees.values()) { t.surname = surnameOf(displayName(byId.get(t.id))); if (t.surname) same.set(t.surname, (same.get(t.surname) ?? 0) + 1); }
  for (const t of trees.values()) {
    const p = byId.get(t.id), given = givenOf(displayName(p)) || "somebody without a name", from = `from ${given}${p.birth?.year ? ` (${p.birth.year})` : ""}`;
    t.name = !t.surname ? `Family of ${given}` : same.get(t.surname) > 1 ? `${t.surname}, ${from}` : t.surname;
    t.title = !t.surname ? `the family of ${given}` : same.get(t.surname) > 1 ? `the ${t.surname} tree ${from}` : `the ${t.surname} tree`;
  }
  for (const [, on] of holding) for (const a of on) for (const b of on) if (a !== b) { const j = trees.get(a).joined; j.set(b, (j.get(b) ?? 0) + 1); }

  const treesOf = (id) => {
    const on = holding.get(id) ?? [], up = parents.get(id) ?? [];
    return [...new Set([own.get(id), ...adopted(id), ...up.map((l) => own.get(l.id)), ...kin.partners(id).map((s) => own.get(s)), ...on])].filter((t) => on.includes(t));
  };
  const jumpFrom = (treeId, id) => {
    const t = trees.get(treeId), mine = own.get(id);
    if (!t?.members.has(id)) return null;
    if (!t.blood.has(id)) return mine !== treeId ? mine : null;
    const other = adopted(id);
    if (!other.length) return null;
    return mine === treeId ? other.find((x) => x !== treeId) ?? null : other.includes(treeId) ? mine : null;
  };
  return { trees, homeId: own.get(focusId), own, people: everybody, linked, kin, treesOf, jumpFrom };
}

/** The people between somebody and the founder of a tree, both included: they are always drawn. */
export function lineTo(forest, treeId, id) {
  const { blood } = forest.trees.get(treeId), out = new Set();
  let level = blood.has(id) ? [id] : [id, ...forest.kin.partners(id).filter((s) => blood.has(s)).slice(0, 1)];
  const from = new Map(level.map((x) => [x, null]));
  if (level.length > 1) { out.add(id); level = [level[1]]; }
  while (level.length) {
    const next = [];
    for (const x of level) {
      if (x === treeId) { for (let y = x; y && !out.has(y); y = from.get(y)) out.add(y); return out; }
      for (const l of forest.kin.parents.get(x)) if (blood.has(l.id) && !from.has(l.id)) { from.set(l.id, x); next.push(l.id); }
    }
    level = next;
  }
  return out.add(id);
}

/** Partners married in whose family has no tree yet, because no parent of theirs is entered; those of the focus's own line first. */
export function couldGrow(forest, focusId) {
  const { kin } = forest, up = [focusId], out = [];
  for (const id of up) for (const l of kin.parents.get(id)) if (!up.includes(l.id)) up.push(l.id);
  for (const id of up) for (const s of [id, ...kin.partners(id)]) {
    const p = kin.byId.get(s), name = surnameOf(displayName(p));
    if (!kin.parents.get(s).length && !forest.trees.has(s) && name && name !== forest.trees.get(forest.own.get(s))?.surname && !out.some((x) => x.id === s)) out.push({ id: s, surname: name });
  }
  return out;
}
