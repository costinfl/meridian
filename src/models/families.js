/*
 * Families: the source of truth for parents and spouses (evidence-model.md, Layer 4).
 *   { id, partner1Id, partner2Id, children: [{ personId, order }], marriage, divorce, status, rationale }
 * `marriage` and `divorce` (feature review, round 1) are facts of the couple, stored once here: a fact's date fields
 * (models/factDate.js), place, note, citations, verified, assertionIds…; null when there is none. Each dated one is a
 * DERIVED event on both partners' timelines (id "<familyId>#marriage"), as fatherId and spouseIds are derived, so it
 * reads like any event; it is changed through models/coupleFacts.js. Families imported before that have a raw
 * { date, placeText } (GEDCOM text): not a fact, left as it is and offered to be joined.
 * A child's `adoptedBy` ("father" | "mother" | "both"; absent: by birth) says which of these parents adopted them; it
 * is derived onto the person as `adoptedBy`, for the parents there are. A child whose parents by birth and adoptive
 * parents are both known is listed in two families, the adoptive one with `adoptedBy`: the parents by birth are then
 * in `fatherId` / `motherId` and the others in the derived `adoptiveParents` ({ fatherId, motherId, adoptedBy }). A
 * step-parent's adoption has the other parent, by birth, in both. Read them all with parentLinks (graph/kinship.js).
 * `partner1Id` fills the `fatherId` slot and `partner2Id` the `motherId` slot of the legacy person
 * fields (same convention as the GEDCOM HUSB/WIFE export); either may be null (unknown).
 * `fatherId`, `motherId` and `spouseIds` on people are DERIVED from families by normalizeProject so
 * existing components, relationship inference and GEDCOM export keep working unchanged (invariant I8).
 * Pure functions: nothing here touches storage or the evidence library.
 */

import { isAdoptive, parentLinks } from "../graph/kinship.js";

export { isAdoptive, parentLinks };
export const COUPLE_FACTS = ["marriage", "divorce"];
/** The couple's marriage or divorce as a fact, or null (none, or the raw text of an earlier GEDCOM import). */
export const coupleFactOf = (family, which) => { const f = family?.[which]; return f && !("placeText" in f) ? f : null; };
export const coupleFactId = (familyId, which) => `${familyId}#${which}`;

/** A name as a wedding gives it: the maiden name when the tree notes one ("Elena Hariton (b. Băltăceanu)"). */
const weddingName = (person) => {
  const m = String(person.name ?? "").match(/^(\S+).*\(b\.\s*([^)]+)\)\s*$/);
  return m ? `${m[1]} ${m[2].trim()}` : person.name || "Unnamed";
};
const VERB = { marriage: ["Marries", "Marriage"], divorce: ["Divorces", "Divorce"] };
export const coupleLabel = (which, other) => (other ? `${VERB[which][0]} ${weddingName(other)}` : VERB[which][1]);

const adoptedByOf = (father, mother) => (father && mother ? "both" : father ? "father" : mother ? "mother" : null);
/** Who adopted, among the parents there are in a set. */
export const adoptedByIn = (set) => adoptedByOf(set?.fatherId && isAdoptive(set, "father"), set?.motherId && isAdoptive(set, "mother"));
const childEntry = (personId, order, adoptedBy) => ({ personId, order, ...(adoptedBy ? { adoptedBy } : {}) });

const key = (a, b) => `${a || ""}|${b || ""}`;
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function createFamily({ partner1Id = null, partner2Id = null, children = [], marriage = null, divorce = null, status = "accepted", rationale = "" } = {}) {
  return {
    id: crypto.randomUUID(),
    partner1Id: partner1Id || null,
    partner2Id: partner2Id || null,
    children: children.map((c, i) => childEntry(c.personId ?? c, c.order ?? i, c.adoptedBy)),
    marriage,
    ...(divorce ? { divorce } : {}),
    status,
    rationale,
  };
}

/** Build families from the legacy fields. Order mirrors the GEDCOM export: parent pairs first, then childless couples. */
export function buildFamilies(people) {
  const byKey = new Map();
  const make = (p1, p2, rationale) => {
    const f = createFamily({ partner1Id: p1, partner2Id: p2, rationale });
    byKey.set(key(p1, p2), f);
    return f;
  };
  for (const p of people ?? []) {
    if (p.fatherId || p.motherId) {
      const f = byKey.get(key(p.fatherId, p.motherId)) ?? make(p.fatherId, p.motherId, "Built from legacy fatherId/motherId");
      f.children.push(childEntry(p.id, f.children.length, p.adoptedBy));
    }
  }
  for (const p of people ?? []) {
    for (const s of p.spouseIds ?? []) {
      const a = p.sex === "F" ? s : p.id, b = p.sex === "F" ? p.id : s;
      if (byKey.has(key(a, b)) || byKey.has(key(b, a))) continue; // one family per couple
      make(a, b, "Built from legacy spouseIds");
    }
  }
  return [...byKey.values()];
}

/** Per child, the families they are listed in: [{ family, entry }]. */
function familiesByChild(families) {
  const out = new Map();
  for (const family of families ?? []) for (const entry of family.children) { if (!out.has(entry.personId)) out.set(entry.personId, []); out.get(entry.personId).push({ family, entry }); }
  return out;
}
const setOf = ({ family, entry }) => {
  const fatherId = family.partner1Id ?? null, motherId = family.partner2Id ?? null;
  return { fatherId, motherId, adoptedBy: adoptedByOf(fatherId && isAdoptive(entry, "father"), motherId && isAdoptive(entry, "mother")) };
};
const sameParents = (a, b) => (!a && !b) || (!!a && !!b && (a.fatherId ?? null) === b.fatherId && (a.motherId ?? null) === b.motherId && (a.adoptedBy ?? null) === b.adoptedBy);
/** The two sets of parents in a child's families: `main` (by birth when known) and `second` (adoptive, beside those by birth). */
function setsIn(list = []) {
  const adoptive = list.map(setOf).find((x) => x.adoptedBy) ?? null;
  // a family never marked comes before one whose adoptive parent is gone
  const birth = [...list].sort((a, b) => !!a.entry.adoptedBy - !!b.entry.adoptedBy).map(setOf).find((x) => !x.adoptedBy) ?? null;
  return birth ? { main: birth, second: adoptive } : { main: adoptive, second: null };
}

/**
 * Return people with fatherId / motherId / spouseIds derived from `families`.
 * Values are only replaced when they differ (null and undefined count as equal; a spouse array is kept
 * as is when it already holds the same people), so an untouched project is returned unchanged.
 */
export function derivePeopleFromFamilies(people, families) {
  let changed = false;
  const couples = coupleEventsOf(people, families);
  const childIn = familiesByChild(families);
  const out = (people ?? []).map((p) => {
    const { main, second } = setsIn(childIn.get(p.id));
    const father = main?.fatherId ?? null, mother = main?.motherId ?? null, adoptedBy = main?.adoptedBy ?? null;
    const spouses = [];
    for (const f of families) {
      const other = f.partner1Id === p.id ? f.partner2Id : f.partner2Id === p.id ? f.partner1Id : undefined;
      if (other && !spouses.includes(other)) spouses.push(other);
    }
    const existing = p.spouseIds ?? [];
    const spouseIds = sameSet(existing, spouses) ? existing : spouses;
    const patch = {};
    if ((p.fatherId ?? null) !== father) patch.fatherId = father;
    if ((p.motherId ?? null) !== mother) patch.motherId = mother;
    if ((p.adoptedBy ?? null) !== adoptedBy) patch.adoptedBy = adoptedBy;
    if (!sameParents(p.adoptiveParents, second)) patch.adoptiveParents = second;
    if (spouseIds !== existing || (p.spouseIds === undefined && spouseIds.length)) patch.spouseIds = spouseIds;
    const events = withCoupleEvents(p.events, couples.get(p.id));
    if (events !== p.events) patch.events = events;
    if (!Object.keys(patch).length) return p;
    changed = true;
    return { ...p, ...patch };
  });
  return changed ? out : people;
}

/** Per person, the events derived from their families' marriages and divorces (those with a year). */
function coupleEventsOf(people, families) {
  const out = new Map();
  let byId = null;
  for (const f of families ?? []) for (const which of COUPLE_FACTS) {
    const fact = coupleFactOf(f, which);
    if (!Number.isInteger(fact?.year)) continue;
    byId ??= new Map((people ?? []).map((p) => [p.id, p]));
    for (const [me, other] of [[f.partner1Id, f.partner2Id], [f.partner2Id, f.partner1Id]]) {
      if (!me || !byId.has(me)) continue;
      if (!out.has(me)) out.set(me, []);
      out.get(me).push({ note: "", color: null, sourceId: null, verified: false, assertionIds: [], preferredAssertionId: null, ...fact,
        id: coupleFactId(f.id, which), familyId: f.id, spouseId: other ?? null, label: coupleLabel(which, byId.get(other)), type: which });
    }
  }
  return out;
}

const sameItem = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k])); };
/** The person's own events with the derived ones brought up to date; the same array when nothing changed. */
function withCoupleEvents(events, derived = []) {
  if (!derived.length && !(events ?? []).some((e) => e?.familyId)) return events;
  const want = new Map(derived.map((e) => [e.id, e]));
  let changed = false;
  const out = [];
  for (const e of events ?? []) {
    if (!e?.familyId) { out.push(e); continue; }
    const now = want.get(e.id);
    want.delete(e.id);
    if (!now) { changed = true; continue; }
    if (sameItem(e, now)) out.push(e); else { out.push(now); changed = true; }
  }
  for (const e of want.values()) { out.push(e); changed = true; }
  return changed ? out : events;
}

/* ---------- family functions: the way parents and spouses are edited ---------- */

export const withoutCoupleFacts = ({ divorce, ...f }) => ({ ...f, marriage: null });   // eslint-disable-line no-unused-vars

export const withFamilies = (project, families) => {
  const people = derivePeopleFromFamilies(project.people, families);
  return { ...project, families, people };
};

/** Both sets of a child's parents as they are stored, for an exact Undo with restoreParentSets. */
export function parentSetsOf(project, childId) {
  const { main, second } = setsIn(familiesByChild(project.families).get(childId));
  return [main, second].filter(Boolean);
}

/** Put the child in the families of these sets ([{ fatherId, motherId, adoptedBy }]) and no others; families left empty are dropped. */
export function restoreParentSets(project, childId, sets) {
  const todo = sets.filter((x) => x.fatherId || x.motherId);
  const matches = (f, x) => (f.partner1Id ?? null) === (x.fatherId || null) && (f.partner2Id ?? null) === (x.motherId || null);
  let families = (project.families ?? []).map((f) => {
    const at = f.children.findIndex((c) => c.personId === childId);
    if (at < 0) return f;
    const i = todo.findIndex((x) => matches(f, x));
    if (i < 0) return { ...f, children: f.children.filter((c) => c.personId !== childId) };
    const [x] = todo.splice(i, 1);
    return { ...f, children: f.children.map((c) => (c.personId === childId ? childEntry(childId, c.order, x.adoptedBy) : c)) };
  });
  for (const x of todo) {
    const at = families.findIndex((f) => matches(f, x));
    if (at >= 0) families = families.map((f, i) => (i === at ? { ...f, children: [...f.children, childEntry(childId, f.children.length, x.adoptedBy)] } : f));
    else families = [...families, createFamily({ partner1Id: x.fatherId, partner2Id: x.motherId, children: [{ personId: childId, adoptedBy: x.adoptedBy }], rationale: "Parents set by the researcher" })];
  }
  families = families.filter((f) => f.children.length || (f.partner1Id && f.partner2Id) || COUPLE_FACTS.some((w) => coupleFactOf(f, w))); // keep couples, drop empty single-parent shells
  return withFamilies(project, families);
}

/** A person's parents by kind: { birth: { father, mother }, adoptive: { father, mother } } (ids or null). */
export function parentSlots(person) {
  const out = { birth: { father: null, mother: null }, adoptive: { father: null, mother: null } };
  for (const { id, role, adoptive } of parentLinks(person)) out[adoptive ? "adoptive" : "birth"][role] ??= id;
  return out;
}

/**
 * Store a child's parents given by kind (parentSlots). The parents by birth are one family and the adoptive ones
 * another; an adoptive parent whose partner is the child's other parent by birth (a step-parent) shares that family.
 */
export function setParentSlots(project, childId, { birth, adoptive }) {
  const families = project.families ?? [];
  const child = (project.people ?? []).find((p) => p.id === childId);
  const together = (a, b) => !!a && !!b && families.some((f) => [f.partner1Id, f.partner2Id].includes(a) && [f.partner1Id, f.partner2Id].includes(b));
  const b = { fatherId: birth.father || null, motherId: birth.mother || null, adoptedBy: null };
  if (!adoptive.father && !adoptive.mother) return restoreParentSets(project, childId, [b]);
  const kept = child?.adoptedBy ? child : child?.adoptiveParents;   // the adoptive family as it was: a parent by birth in it stays
  const shared = (mine, other, role) => (mine && other && (kept?.[`${role}Id`] === other || together(mine, other)) ? other : null);
  const a = { fatherId: adoptive.father || shared(adoptive.mother, b.fatherId, "father"), motherId: adoptive.mother || shared(adoptive.father, b.motherId, "mother"),
    adoptedBy: adoptedByOf(adoptive.father, adoptive.mother) };
  // every parent by birth is in the adoptive family already: one family says it all
  const inside = (!b.fatherId || b.fatherId === a.fatherId) && (!b.motherId || b.motherId === a.motherId);
  return restoreParentSets(project, childId, inside ? [a] : [b, a]);
}

/** Set (or clear) the parents of a child, one set; a parent who stays keeps being adoptive or not. */
export function setParents(project, childId, { fatherId = null, motherId = null } = {}) {
  const was = parentSlots((project.people ?? []).find((p) => p.id === childId));
  const slots = { birth: { father: null, mother: null }, adoptive: { father: null, mother: null } };
  for (const [role, id] of [["father", fatherId], ["mother", motherId]]) if (id) slots[was.adoptive[role] === id ? "adoptive" : "birth"][role] = id;
  return setParentSlots(project, childId, slots);
}

/** The child was adopted by this parent ("father" | "mother"), or is theirs by birth. Nothing happens when the other place is taken. */
export function setAdoptive(project, childId, role, adoptive) {
  const slots = parentSlots((project.people ?? []).find((p) => p.id === childId));
  const [from, to] = adoptive ? ["birth", "adoptive"] : ["adoptive", "birth"];
  if (!slots[from][role] || slots[to][role]) return project;
  slots[to][role] = slots[from][role]; slots[from][role] = null;
  return setParentSlots(project, childId, slots);
}

/** Record that two people are partners (creates a childless family unless one exists). */
export function addPartners(project, personAId, personBId) {
  const families = project.families ?? [];
  if (families.some((f) => (f.partner1Id === personAId && f.partner2Id === personBId) || (f.partner1Id === personBId && f.partner2Id === personAId))) return project;
  const a = (project.people ?? []).find((p) => p.id === personAId);
  const [p1, p2] = a?.sex === "F" ? [personBId, personAId] : [personAId, personBId];
  return withFamilies(project, [...families, createFamily({ partner1Id: p1, partner2Id: p2, rationale: "Partners set by the researcher" })]);
}

/** Remove the partnership between two people, with their marriage and divorce; their shared children stay with the family as a single-parent family. */
export function removePartners(project, personAId, personBId) {
  const families = (project.families ?? []).flatMap((f) => {
    const pair = (f.partner1Id === personAId && f.partner2Id === personBId) || (f.partner1Id === personBId && f.partner2Id === personAId);
    if (!pair) return [f];
    return f.children.length ? [{ ...withoutCoupleFacts(f), partner2Id: null, rationale: `${f.rationale} (partnership removed)`.trim() }] : [];
  });
  return withFamilies(project, families);
}
