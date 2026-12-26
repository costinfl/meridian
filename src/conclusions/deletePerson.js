/*
 * Deleting a person of the tree (reviewer decision, 2026-12-15). A USER ACTION on the project object (pure).
 * What goes: the person and their own facts, their place in families, their lane brackets, the evidence attached to
 * their facts (conclusionEvidence entries), relationships with them, proof-note subjects pointing at what went, and
 * their place on the board and in the research log. What stays: the library (sources, records, assertions: I1) and the history of record
 * links, which are superseded, not removed: an accepted link is unlinked (and the proposals rejected only because of
 * it come back for other people), a proposal is rejected, both with the rationale "Person deleted". The record
 * people are then waiting again in Matches. A marriage or divorce stored on the couple becomes an ordinary event of the
 * partner who stays, with its evidence; without a year it cannot stand on a timeline, and goes. Undo is the caller's: it keeps the project from before.
 */
import { asOwnEvent, movedRefs } from "../models/coupleFacts.js";
import { COUPLE_FACTS, coupleFactId, coupleFactOf, withoutCoupleFacts, derivePeopleFromFamilies, parentLinks } from "../models/families.js";
import { currentLinks, decideLink } from "./personaLinks.js";
import { unlinkMatch } from "./matching.js";
import { researchWithout } from "./researchLog.js";
import { displayName } from "../models/project.js";

export const PERSON_DELETED = "Person deleted";
const factCount = (p) => (p.birth?.year != null || p.birth?.place ? 1 : 0) + (p.death?.year != null || p.death?.place ? 1 : 0)
  + (p.events?.length ?? 0) + (p.periods?.length ?? 0) + (p.groups?.length ?? 0) + (p.media?.length ?? 0);
const isPersonRef = (personId) => (ref) => ref?.kind === "fact" && String(ref.id).startsWith(`${personId}#`);

/** What deleting a person would take away, for the confirmation. Null for an unknown person. */
export function deletionSummary(project, personId) {
  const person = (project.people ?? []).find((p) => p.id === personId);
  if (!person) return null;
  const links = currentLinks(project).filter((l) => l.personId === personId && l.status !== "rejected");
  return {
    name: displayName(person),
    facts: factCount(person),
    parents: parentLinks(person).length,
    spouses: (person.spouseIds ?? []).length,
    children: (project.people ?? []).filter((c) => parentLinks(c).some((x) => x.id === personId)).length,
    linked: links.filter((l) => l.status === "accepted").length,
    proposed: links.filter((l) => l.status === "candidate").length,
    evidence: (project.conclusionEvidence ?? []).filter((c) => isPersonRef(personId)(c.conclusion)).length,
    undatedCouple: (project.families ?? []).filter((f) => (f.partner1Id === personId && f.partner2Id) || (f.partner2Id === personId && f.partner1Id))
      .flatMap((f) => COUPLE_FACTS.map((w) => coupleFactOf(f, w))).filter((f) => f && !Number.isInteger(f.year)).length,
    last: (project.people ?? []).length <= 1,
  };
}

/** USER ACTION: delete a person. Returns { project, summary }. Throws for an unknown person or the last one. */
export function deletePerson(project, personId, { decidedBy } = {}) {
  if (!decidedBy || !String(decidedBy).trim()) throw new Error("decidedBy is required");
  const summary = deletionSummary(project, personId);
  if (!summary) throw new Error(`No person ${personId}`);
  if (summary.last) throw new Error("A project needs at least one person");

  // record links: superseded (history kept); accepted ones first, so proposals rejected because of them come back
  let next = project;
  for (const l of currentLinks(next).filter((x) => x.personId === personId && x.status === "accepted")) {
    next = unlinkMatch(next, l.id, { decidedBy, rationale: PERSON_DELETED }).project;
  }
  for (const l of currentLinks(next).filter((x) => x.personId === personId && x.status === "candidate")) {
    next = decideLink(next, l.id, "rejected", { decidedBy, rationale: PERSON_DELETED }).project;
  }

  // families: the person leaves as partner and child; empty shells go (as setParents does)
  const before = new Set((next.families ?? []).map((f) => f.id));
  // the couple's marriage and divorce: an ordinary event of the partner who stays
  const own = new Map(), renamed = new Map(), goneRefs = new Set();
  const leaving = (next.people ?? []).find((p) => p.id === personId);
  for (const f of next.families ?? []) {
    if (f.partner1Id !== personId && f.partner2Id !== personId) continue;
    const stays = f.partner1Id === personId ? f.partner2Id : f.partner1Id;
    for (const which of COUPLE_FACTS) {
      const fact = coupleFactOf(f, which);
      if (!fact) continue;
      const ref = coupleFactId(f.id, which);
      if (!stays || !Number.isInteger(fact.year)) { goneRefs.add(ref); continue; }
      const e = asOwnEvent(fact, which, leaving);
      own.set(stays, [...(own.get(stays) ?? []), e]);
      renamed.set(ref, `${stays}#event:${e.id}`);
    }
  }
  if (own.size) next = { ...next, people: next.people.map((p) => (own.has(p.id) ? { ...p, events: [...(p.events ?? []), ...own.get(p.id)] } : p)), ...movedRefs(next, (id) => renamed.get(id) ?? id) };
  const families = (next.families ?? []).map((f) => ({
    ...(f.partner1Id === personId || f.partner2Id === personId ? withoutCoupleFacts(f) : f),
    partner1Id: f.partner1Id === personId ? null : f.partner1Id,
    partner2Id: f.partner2Id === personId ? null : f.partner2Id,
    children: f.children.filter((c) => c.personId !== personId),
  })).filter((f) => f.children.length || (f.partner1Id && f.partner2Id));
  const kept = new Set(families.map((f) => f.id));
  const droppedFamilies = new Set([...before].filter((id) => !kept.has(id)));
  const people = derivePeopleFromFamilies((next.people ?? []).filter((p) => p.id !== personId), families);

  const gone = (ref) => isPersonRef(personId)(ref) || (ref?.kind === "fact" && goneRefs.has(ref.id)) || (ref?.kind === "family" && droppedFamilies.has(ref.id));
  // conclusions: also a tie to them as parent or child, and the couple they were part of (conflicts, 2026-12-23)
  const couples = new Set((next.families ?? []).filter((f) => f.partner1Id === personId || f.partner2Id === personId).map((f) => f.id));
  const goneSubject = (ref) => gone(ref) || (ref?.kind === "parent" && String(ref.id).split(">").includes(personId)) || (ref?.kind === "family" && couples.has(ref.id));
  const settings = { ...(next.settings ?? {}) };
  settings.relativeIds = (settings.relativeIds ?? []).filter((id) => id !== personId);
  if (settings.focusPersonId === personId) {
    settings.focusPersonId = settings.relativeIds[0] ?? people[0].id;
    settings.relativeIds = settings.relativeIds.filter((id) => id !== settings.focusPersonId);
  }
  if (settings.noteFactSkips) settings.noteFactSkips = settings.noteFactSkips.filter((k) => !k.endsWith(`>${personId}`));
  if (settings.matching?.prints?.[personId] != null) {
    const { [personId]: _, ...prints } = settings.matching.prints;
    settings.matching = { ...settings.matching, prints };
  }

  next = {
    ...next,
    people,
    families,
    annotations: (next.annotations ?? []).filter((a) => a.laneKey !== `p:${personId}`),
    conclusionEvidence: (next.conclusionEvidence ?? []).filter((c) => !gone(c.conclusion)),
    relationships: (next.relationships ?? []).filter((r) => r.personAId !== personId && r.personBId !== personId),
    proofNotes: (next.proofNotes ?? []).map((n) => (n.subjects?.some(goneSubject) ? { ...n, subjects: n.subjects.filter((s) => !goneSubject(s)) } : n)).filter((n, i) => n.subjects?.length || !next.proofNotes[i].subjects?.length),   // one about nothing else goes too
    ...(next.conflictChecks ? { conflictChecks: next.conflictChecks.filter((c) => !goneSubject(c.conclusion)) } : {}),
    settings,
  };
  return { project: researchWithout(next, personId), summary };
}

/**
 * True when two versions of a project differ only in where the board is (settings.view) or when they were saved
 * (updatedAt). The Undo notice of a deletion stays until something else changes (PR #25 review, a).
 */
export function sameButView(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (k === "updatedAt") continue;
    if (k === "settings") {
      const sa = a.settings ?? {}, sb = b.settings ?? {};
      for (const s of new Set([...Object.keys(sa), ...Object.keys(sb)])) if (s !== "view" && sa[s] !== sb[s]) return false;
    } else if (a[k] !== b[k]) return false;
  }
  return true;
}
