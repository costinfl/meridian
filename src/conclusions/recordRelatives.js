/*
 * Relatives from a record (reviewer's choices, 2026-12-17): a record names relatives (a baptism the child's father,
 * mother and godparents; a marriage the groom and the bride). When the timeline lacks the relation, the person's
 * record row offers it, from either side: "Add Dumitru as father", "Add Gheorghe as child", "Add Maria as
 * godparent". A record person not linked to anyone yet is offered as a new person, made from the record (name and
 * sex) and linked by the same click. A parent slot that holds someone else is shown, not changed.
 * The offers are pure and read-only (I7); `addRecordRelative` is a USER ACTION (I6). Assertions are only confirmed
 * (I1): the record's stated relation, when it is still proposed ("Confirm and add").
 */
import { currentLinks, addLink, decideLink } from "./personaLinks.js";
import { createPersonFromPersonas } from "./matching.js";
import { addConclusionEvidence, addRelationship } from "./conclusions.js";
import { displayName } from "../models/project.js";
import { setParent, addSpouse, wouldLoop } from "../models/personEdit.js";
import { parentLinks, parentSetsOf, parentSlots, restoreParentSets, removePartners, derivePeopleFromFamilies } from "../models/families.js";

const STATED = ["childOf", "parentOf", "spouseOf", "godparentOf"];
const BIRTH_KINDS = ["baptism", "birth"];
const MALE_ROLES = ["father", "groom"], FEMALE_ROLES = ["mother", "bride"];
const SEX_WORD = { m: "M", male: "M", man: "M", b: "M", barbat: "M", "bărbat": "M", f: "F", female: "F", woman: "F", femeie: "F" };

/**
 * The snapshot read once for the offers: each persona's current assertions (decisions applied; superseded left out),
 * personas by record. `relativesIndex(snapshot)` is passed to `relativesFor` for every record of a list.
 */
export function relativesIndex(snapshot) {
  const decisionOf = new Map((snapshot?.decisions ?? []).map((d) => [d.assertionId, d.status]));
  const superseded = new Set((snapshot?.assertions ?? []).map((a) => a.supersedesId).filter(Boolean));
  const bySubject = new Map();
  for (const a of snapshot?.assertions ?? []) {
    if (a.subjectType !== "persona" || superseded.has(a.id)) continue;
    if (!bySubject.has(a.subjectId)) bySubject.set(a.subjectId, []);
    bySubject.get(a.subjectId).push({ ...a, status: decisionOf.get(a.id) ?? a.status });
  }
  const personasOf = new Map();
  for (const p of snapshot?.personas ?? []) { if (!personasOf.has(p.recordId)) personasOf.set(p.recordId, []); personasOf.get(p.recordId).push(p); }
  const records = new Map((snapshot?.records ?? []).map((r) => [r.id, r]));
  return { bySubject, personasOf, records };
}

// the record's own word on a persona: its confirmed value first, else the latest not rejected
const valueOf = (idx, personaId, property) => {
  const list = (idx.bySubject.get(personaId) ?? []).filter((a) => a.property === property && !a.objectPersonaId && a.status !== "rejected");
  return (list.find((a) => a.status === "confirmed") ?? list[list.length - 1])?.originalValue ?? "";
};
const sexOf = (idx, persona) => SEX_WORD[String(valueOf(idx, persona.id, "sex")).trim().toLowerCase()]
  ?? (MALE_ROLES.includes(persona.role) ? "M" : FEMALE_ROLES.includes(persona.role) ? "F" : "U");

/** A new person from a record person: the name as the record gives it, the sex it states or its role implies. */
export const draftOf = (idx, persona) => ({ name: valueOf(idx, persona.id, "name") || persona.nameAsWritten || "Unnamed", sex: sexOf(idx, persona) });

/**
 * The relation of `other` to `me` in the record, from me's side: parent | child | spouse | godparent | godchild, and
 * the stated assertion behind it (or null when the roles decide). A stated relation that was rejected gives none.
 */
export function relationIn(idx, record, me, other) {
  const between = [...(idx.bySubject.get(me.id) ?? []).filter((a) => a.objectPersonaId === other.id).map((a) => ({ a, mine: true })),
    ...(idx.bySubject.get(other.id) ?? []).filter((a) => a.objectPersonaId === me.id).map((a) => ({ a, mine: false }))]
    .filter(({ a }) => STATED.includes(a.property));
  if (between.length) {
    const live = between.find(({ a }) => a.status !== "rejected");
    if (!live) return null;
    const { a, mine } = live;
    const relation = a.property === "spouseOf" ? "spouse"
      : a.property === "childOf" ? (mine ? "parent" : "child")
      : a.property === "parentOf" ? (mine ? "child" : "parent")
      : mine ? "godchild" : "godparent";
    return { relation, assertion: a };
  }
  const r = (x) => x.role, kind = record?.kind;
  if (BIRTH_KINDS.includes(kind) && r(me) === "child" && ["father", "mother"].includes(r(other))) return { relation: "parent", assertion: null };
  if (BIRTH_KINDS.includes(kind) && ["father", "mother"].includes(r(me)) && r(other) === "child") return { relation: "child", assertion: null };
  if (kind === "marriage" && ((r(me) === "groom" && r(other) === "bride") || (r(me) === "bride" && r(other) === "groom"))) return { relation: "spouse", assertion: null };
  if (kind === "baptism" && r(me) === "child" && r(other) === "godparent") return { relation: "godparent", assertion: null };
  if (kind === "baptism" && r(me) === "godparent" && r(other) === "child") return { relation: "godchild", assertion: null };
  return null;
}

const slotFor = (persona, sex) => (persona.role === "mother" ? "mother" : persona.role === "father" ? "father" : sex === "F" ? "mother" : "father");
const WORD = { parent: (slot) => slot, child: () => "child", godparent: () => "godparent", godchild: () => "godchild",
  spouse: (_, sex) => (sex === "F" ? "wife" : sex === "M" ? "husband" : "spouse") };
/**
 * Which of a child's parents a record speaks of: a birth or baptism the parents by birth, an adoption the adoptive
 * ones; another record (a marriage, a death) does not say, so there any parent in the place counts.
 */
const kindOfParent = (record) => (record?.kind === "adoption" ? "adoptive" : BIRTH_KINDS.includes(record?.kind) ? "birth" : null);
const isParentIn = (child, slot, id) => parentLinks(child).some((x) => x.id === id && x.role === slot);
const holderOf = (child, slot, kind) => { const s = parentSlots(child); return kind ? s[kind][slot] : s.birth[slot] ?? s.adoptive[slot]; };
const isGodpair = (r, godparentId, godchildId) => r.type === "godparent" && r.status !== "rejected"
  && ((r.personAId === godparentId && r.personBId === godchildId) || (r.personAId === godchildId && r.personBId === godparentId));

/**
 * The relatives a record gives a person: `offers` (what the timeline lacks: [{ relation, slot, otherPersonaId, otherName,
 * otherPersonId|null, newPerson|null, assertionIds, needsConfirm, label, key }]), `present` (already on the timeline:
 * ["father Dumitru Hariton"]) and `notes` (a parent slot held by someone else; a record person still waiting in Matches).
 */
// the people and links of a project, once per project (relativesFor runs for every record of every person shown)
const indexOf = new WeakMap();
function projectIndex(project) {
  let x = indexOf.get(project);
  if (!x || x.peopleOf !== project.people || x.linksOf !== project.personaLinks) {   // kept while the same lists
    const acceptedOf = new Map(), waiting = new Set();
    for (const l of currentLinks(project)) {
      if (l.status === "accepted" && !acceptedOf.has(l.personaId)) acceptedOf.set(l.personaId, l);   // the first, as links.find gave
      if (l.status === "candidate") waiting.add(l.personaId);
    }
    x = { peopleOf: project.people, linksOf: project.personaLinks, people: new Map((project.people ?? []).map((p) => [p.id, p])), acceptedOf, waiting };
    indexOf.set(project, x);
  }
  return x;
}

/** The other spouse of a marriage or divorce record, when their record person is accepted as a spouse of `personId` in the tree. */
export function spouseInRecord(idx, project, { personId, recordId }) {
  const { people, acceptedOf } = projectIndex(project);
  const spouses = people.get(personId)?.spouseIds ?? [];
  return (idx.personasOf.get(recordId) ?? []).map((p) => acceptedOf.get(p.id)?.personId).find((id) => id && spouses.includes(id)) ?? null;
}

export function relativesFor(idx, project, { personId, recordId, myPersonas }) {
  const out = { offers: [], present: [], notes: [] };
  const record = idx.records.get(recordId);
  const { people, acceptedOf, waiting } = projectIndex(project);
  const me = people.get(personId);
  if (!record || !me) return out;
  const mine = new Set(myPersonas.map((p) => p.id));
  const seen = new Set();
  for (const my of myPersonas) {
    for (const other of idx.personasOf.get(recordId) ?? []) {
      if (mine.has(other.id)) continue;
      const rel = relationIn(idx, record, my, other);
      if (!rel) continue;
      const accepted = acceptedOf.get(other.id);
      const isWaiting = waiting.has(other.id);
      if (accepted?.personId === personId) continue;
      const them = accepted ? people.get(accepted.personId) : null;
      if (accepted && !them) continue;
      const draft = them ? null : draftOf(idx, other);
      const name = them ? displayName(them) : draft.name;
      const sex = them ? them.sex : draft.sex;
      const key = `${rel.relation}:${other.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // the slot a parent takes: the record person's role, else the sex
      const slot = rel.relation === "parent" ? slotFor(other, sex) : rel.relation === "child" ? slotFor(my, me.sex) : null;
      const kind = kindOfParent(record), adoptive = kind === "adoptive" && ["parent", "child"].includes(rel.relation);
      const word = `${adoptive ? (rel.relation === "parent" ? "adoptive " : "adopted ") : ""}${WORD[rel.relation](slot, sex)}`;
      // already on the timeline? a different parent in the slot? (shown, not changed)
      if (them) {
        let has = false, held = null;
        if (rel.relation === "parent") { const cur = holderOf(me, slot, kind); has = isParentIn(me, slot, them.id); if (cur && !has) held = { who: me, current: people.get(cur) }; }
        else if (rel.relation === "child") { const cur = holderOf(them, slot, kind); has = isParentIn(them, slot, personId); if (cur && !has) held = { who: them, current: people.get(cur) }; }
        else if (rel.relation === "spouse") has = (me.spouseIds ?? []).includes(them.id);
        else has = (project.relationships ?? []).some((r) => (rel.relation === "godparent" ? isGodpair(r, them.id, personId) : isGodpair(r, personId, them.id)));
        if (has) { out.present.push(`${word} ${name}`); continue; }
        if (held) {
          out.notes.push({ key, kind: "conflict", childId: held.who.id, parentId: held.current?.id ?? null, slot, otherPersonaId: held.who === me ? other.id : my.id, otherName: held.who === me ? name : displayName(me), linked: !!them, proposed: rel.assertion?.status === "proposed", text: `The record names ${name} as ${held.who === me ? "" : `${displayName(held.who)}'s `}${slot}; the timeline has ${held.current ? displayName(held.current) : "someone else"}.` });
          continue;
        }
      } else if (isWaiting) {
        out.notes.push({ key, kind: "waiting", text: `The record names ${name} as ${word}: waiting in Matches, accept or create them there first.` });
        continue;
      } else if (rel.relation === "spouse" && (me.spouseIds ?? []).length) {
        // the person has a spouse already: the record's bride may be her under another name (PR #39 review, a)
        const spouses = me.spouseIds.map((id) => people.get(id)).filter(Boolean);
        out.notes.push({ key, kind: "spouse-known", otherPersonaId: other.id, otherName: name, word,
          sameAs: spouses.map((sp) => ({ personId: sp.id, name: displayName(sp) })),
          text: `The record names ${name} as ${word}; the timeline has ${spouses.map(displayName).join(", ")}.` });
        continue;
      } else if (rel.relation === "parent" && holderOf(me, slot, kind)) {
        const current = people.get(holderOf(me, slot, kind));
        out.notes.push({ key, kind: "conflict", childId: me.id, parentId: current?.id ?? null, slot, otherPersonaId: other.id, otherName: name, linked: !!them, proposed: rel.assertion?.status === "proposed", text: `The record names ${name} as ${slot}; the timeline has ${current ? displayName(current) : "someone else"}.` });
        continue;
      }
      const a = rel.assertion;
      const needsConfirm = a?.status === "proposed";
      out.offers.push({
        key, relation: rel.relation, slot, word, ...(adoptive ? { adoptive } : {}), otherPersonaId: other.id, otherName: name, otherPersonId: them?.id ?? null,
        newPerson: draft, assertionIds: a ? [a.id] : [], needsConfirm,
        label: `${needsConfirm ? "Confirm and add" : "Add"} ${name} as ${word}${draft ? " (new person)" : ""}`,
      });
    }
  }
  return out;
}

/**
 * Pure: put the relation on the project. Returns { project, done } where `done` says exactly what was added, for
 * undoRecordRelative: { personId, otherPersonId, created, relation, slot, childId, before, relationshipId, evidenceId }.
 */
export function applyRecordRelative(project, { personId, recordId, offer, decidedBy = "user", newId = null }) {
  const me = (project.people ?? []).find((p) => p.id === personId);
  if (!me) throw new Error("that person no longer exists");
  let next = project, otherId = offer.otherPersonId, created = false;
  if (!otherId) {
    const made = createPersonFromPersonas(next, [offer.otherPersonaId], offer.newPerson, { decidedBy });
    next = made.project; otherId = made.person.id; created = true;
    if (newId) {   // a fixed id, so a second apply (to the latest project) makes the same person
      next = { ...next, people: next.people.map((p) => (p.id === otherId ? { ...p, id: newId } : p)),
        personaLinks: next.personaLinks.map((l) => (l.personId === otherId ? { ...l, personId: newId } : l)) };
      otherId = newId;
    }
  }
  const done = { personId, otherPersonId: otherId, created, relation: offer.relation, slot: offer.slot, childId: null, before: null, relationshipId: null, evidenceId: null, spouseAdded: false };
  let conclusion = null;
  if (offer.relation === "parent" || offer.relation === "child") {
    const childId = offer.relation === "parent" ? personId : otherId, parentId = offer.relation === "parent" ? otherId : personId;
    const child = next.people.find((p) => p.id === childId);
    const held = parentSlots(child)[offer.adoptive ? "adoptive" : "birth"][offer.slot];
    if (held && held !== parentId) throw new Error(`${displayName(child)} already has a ${offer.slot} on the timeline`);
    if (wouldLoop(next, childId, parentId)) throw new Error("That would make a person their own ancestor");
    done.childId = childId; done.before = parentSetsOf(next, childId);
    next = setParent(next, childId, offer.slot, parentId, { adoptive: !!offer.adoptive });
    const fam = (next.families ?? []).find((f) => [f.partner1Id, f.partner2Id].includes(parentId) && f.children.some((c) => c.personId === childId));
    if (fam) { next = { ...next, families: next.families.map((f) => (f.id === fam.id ? { ...f, fromRecordId: f.fromRecordId ?? recordId } : f)) }; conclusion = { kind: "family", id: fam.id }; }
  } else if (offer.relation === "spouse") {
    done.spouseAdded = !(next.people.find((p) => p.id === personId)?.spouseIds ?? []).includes(otherId);
    next = addSpouse(next, personId, otherId);
    const fam = (next.families ?? []).find((f) => (f.partner1Id === personId && f.partner2Id === otherId) || (f.partner1Id === otherId && f.partner2Id === personId));
    if (fam) { next = { ...next, families: next.families.map((f) => (f.id === fam.id ? { ...f, fromRecordId: f.fromRecordId ?? recordId } : f)) }; conclusion = { kind: "family", id: fam.id }; }
  } else {
    const [godparent, godchild] = offer.relation === "godparent" ? [otherId, personId] : [personId, otherId];
    const r = addRelationship(next, { personAId: godparent, personBId: godchild, type: "godparent", rationale: "From the record" });
    const item = { ...r.item, status: "accepted", decidedBy, decidedAt: new Date().toISOString(), fromRecordId: recordId };
    next = { ...r.project, relationships: r.project.relationships.map((x) => (x.id === item.id ? item : x)) };
    done.relationshipId = item.id; conclusion = { kind: "relationship", id: item.id };
  }
  if (conclusion && offer.assertionIds.length) {
    const e = addConclusionEvidence(next, { conclusion, assertionId: offer.assertionIds[0] });
    if (e.project !== next) done.evidenceId = e.item.id;
    next = e.project;
  }
  return { project: next, done };
}

/** Pure: Undo of an added relative: exactly what was added goes (the parent slot as it was, the couple, the godparent tie, the evidence entry, the person made from the record and their link); other changes since are kept. */
export function undoRecordRelative(project, done) {
  let next = project;
  if (done.childId && done.before) next = restoreParentSets(next, done.childId, done.before);
  if (done.spouseAdded) next = removePartners(next, done.personId, done.otherPersonId);
  if (done.relationshipId) next = { ...next, relationships: (next.relationships ?? []).filter((r) => r.id !== done.relationshipId) };
  if (done.evidenceId) next = { ...next, conclusionEvidence: (next.conclusionEvidence ?? []).filter((e) => e.id !== done.evidenceId) };
  if (done.created) {
    const gone = done.otherPersonId;
    const families = (next.families ?? []).map((f) => ({ ...f, partner1Id: f.partner1Id === gone ? null : f.partner1Id, partner2Id: f.partner2Id === gone ? null : f.partner2Id,
      children: f.children.filter((c) => c.personId !== gone) })).filter((f) => f.children.length || (f.partner1Id && f.partner2Id));
    next = { ...next, families, people: derivePeopleFromFamilies((next.people ?? []).filter((p) => p.id !== gone), families),
      personaLinks: (next.personaLinks ?? []).filter((l) => l.personId !== gone),
      relationships: (next.relationships ?? []).filter((r) => r.personAId !== gone && r.personBId !== gone) };
  }
  return next;
}

/**
 * USER ACTION: the record person is someone already on the timeline (the spouse under another name; PR #39 review,
 * a): their link is accepted for that person. Returns { project, done: { linkIds } } for undoRecordLink.
 */
export function linkRecordPerson(project, { personaId, personId, decidedBy = "user" }) {
  if (!(project.people ?? []).some((p) => p.id === personId)) throw new Error("that person no longer exists");
  const before = new Set((project.personaLinks ?? []).map((l) => l.id));
  const added = addLink(project, { personId, personaId, method: "manual", rationale: "The same person, from a record's relatives" });
  const next = decideLink(added.project, added.link.id, "accepted", { decidedBy, rationale: "The same person, from a record's relatives" }).project;
  return { project: next, done: { linkIds: next.personaLinks.filter((l) => !before.has(l.id)).map((l) => l.id) } };
}

/** Pure: Undo of linkRecordPerson: the link entries it added go. */
export const undoRecordLink = (project, done) => ({ ...project, personaLinks: (project.personaLinks ?? []).filter((l) => !done.linkIds.includes(l.id)) });

/** USER ACTION: add the offered relative (relativesFor) from the record; the record's stated relation is confirmed when still proposed. */
export async function addRecordRelative({ library, project, personId, recordId, offer, decidedBy = "user", newId = null }) {
  if (!offer) throw new Error("nothing to add from this record");
  for (const id of offer.assertionIds) {
    const a = await library.assertions.get(id);
    if (!a) throw new Error("the record's relation no longer exists");
    if (a.status === "rejected") throw new Error("the record's relation was rejected; correct it first");
    if (a.status === "proposed") await library.assertions.confirmAssertion(id, { decidedBy });
  }
  return applyRecordRelative(project, { personId, recordId, offer, decidedBy, newId });
}
