// Withdraw a record (reviewer's choices, 2026-12-17): a record read by mistake or read twice is taken out of every
// list. What it is used for is shown first (links to people in the tree, evidence attached to timeline facts, note
// links); withdrawing ends those (kept in their history) and marks the record (src/evidence/withdrawal.js). The
// timeline facts themselves stay. The mark remembers what was ended; Restore offers each of those back, to tick (PR #43
// review, a), when nothing has changed it since.

import { markWithdrawn, markRestored, withdrawalOf, noteLinks, linkNote, unlinkNote, recordLabel, scanLinks, linkIndexEntry, unlinkIndexEntry } from "../evidence/index.js";
import { currentLinks, currentLinkFor, decideLink, reopenLink } from "./personaLinks.js";
import { ARRAY_OF, detachFromProject, detachableIds, factOf, factRefOf, isEntryOf } from "./attachedEvidence.js";
import { attachToProject } from "./factEvidence.js";
import { displayName } from "../models/project.js";

const RATIONALE = "Record withdrawn";
const RESTORED = "Record restored";

/** "<personId>#birth" / "<personId>#event:<factId>" → { personId, kind, factId }. */
function parseRef(ref) {
  const [personId, rest] = String(ref).split("#");
  const [kind, factId = null] = (rest ?? "").split(":");
  return { personId, kind, factId };
}

function factLabel(project, { personId, kind, factId }) {
  const { person, fact } = factOf(project, personId, kind, factId);
  if (!person) return null;
  const who = displayName(person);
  if (kind === "birth" || kind === "death") return `${who}'s ${kind}`;
  return `${who}'s ${fact?.label ? `“${fact.label}”` : kind}${ARRAY_OF[kind] && !fact ? " (gone)" : ""}`;
}

/** The record's own and its personas' assertion ids, and its personas. */
async function partsOf(library, recordId) {
  const record = await library.records.getRecord(recordId);
  if (!record) throw new Error(`No record ${recordId}`);
  const personas = await library.records.personasOf(recordId);
  const assertions = [];
  for (const id of [recordId, ...personas.map((p) => p.id)]) assertions.push(...await library.assertions.listCurrentBySubject(id));
  return { record, personas, assertions };
}

/**
 * What withdrawing the record would change (read-only): { label, links: [{ link, personaName, personName }],
 * facts: [{ personId, kind, factId, label, assertionIds }], notes: [{ recordId, label, role: "entry" | "note" }],
 * confirmed, proposed }. `project` may be null (then only the evidence half is known).
 */
export async function withdrawalEffects({ library, project = null, recordId }) {
  const { record, personas, assertions } = await partsOf(library, recordId);
  const personaIds = new Set(personas.map((p) => p.id));
  const ids = new Set(assertions.map((a) => a.id));
  const people = new Map((project?.people ?? []).map((p) => [p.id, p]));
  const links = project ? currentLinks(project).filter((l) => personaIds.has(l.personaId) && (l.status === "accepted" || l.status === "candidate"))
    .map((link) => ({ link, personaName: personas.find((p) => p.id === link.personaId)?.nameAsWritten ?? "", personName: people.has(link.personId) ? displayName(people.get(link.personId)) : "someone no longer in the tree" })) : [];
  const facts = [];
  if (project) {
    const byFact = new Map();
    for (const e of project.conclusionEvidence ?? []) {
      if (e.conclusion?.kind !== "fact" || e.detachedAt || !ids.has(e.assertionId)) continue;
      const ref = parseRef(e.conclusion.id);
      const can = new Set(detachableIds(project, ref.personId, ref.kind, ref.factId));
      if (!can.has(e.assertionId)) continue;
      const key = e.conclusion.id;
      if (!byFact.has(key)) byFact.set(key, { ...ref, label: factLabel(project, ref), assertionIds: [], stances: {} });
      byFact.get(key).assertionIds.push(e.assertionId);
      byFact.get(key).stances[e.assertionId] = e.stance ?? "supports";
    }
    facts.push(...[...byFact.values()].filter((f) => f.label));
  }
  const notes = [];
  const nl = await noteLinks(library);
  const labelOf = async (id) => { const r = await library.records.getRecord(id); return r ? recordLabel(r, await library.records.personasOf(id)) : "a record"; };
  // who of the note the link is about (to link it again the same way on Restore)
  const subjectOf = async (noteId) => {
    for (const p of await library.records.personasOf(noteId)) if (nl.subjectOf.has(p.id)) return { notePersonaId: p.id, entryPersonaId: nl.subjectOf.get(p.id) };
    return { notePersonaId: null, entryPersonaId: null };
  };
  if (nl.entryOf.has(recordId)) {
    const entryId = nl.entryOf.get(recordId);
    notes.push({ recordId: entryId, label: await labelOf(entryId), role: "entry", noteRecordId: recordId, entryRecordId: entryId, ...await subjectOf(recordId) });
  }
  for (const noteId of nl.notesOf.get(recordId) ?? []) notes.push({ recordId: noteId, label: await labelOf(noteId), role: "note", noteRecordId: noteId, entryRecordId: recordId, ...await subjectOf(noteId) });
  // an Archives index entry and its scan (Archives indexes, part B): this record is the index entry, or its scan
  const scans = [];
  const sl = await scanLinks(library);
  if (sl.scanOf.has(recordId)) { const other = sl.scanOf.get(recordId); scans.push({ indexRecordId: recordId, recordId: other, label: await labelOf(other), role: "scan" }); }
  for (const id of sl.indexOf.get(recordId) ?? []) scans.push({ indexRecordId: id, recordId, label: await labelOf(id), role: "index" });
  const count = (status) => assertions.filter((a) => a.status === status && !["withdrawn", "noteOn", "noteSubjectOf", "indexEntryOf"].includes(a.property)).length;
  return { label: recordLabel(record, personas), links, facts, notes, scans, confirmed: count("confirmed"), proposed: count("proposed") };
}

/**
 * USER ACTION: withdraw a record. Its links to people in the tree end (rejected, "Record withdrawn"; history kept), the
 * evidence it gave timeline facts is detached (the facts stay), its note links end, and the record is marked
 * withdrawn. Returns { project (unchanged when null was given), effects }.
 */
export async function withdrawRecord({ library, project = null, recordId, reason = "", decidedBy = "user" }) {
  const effects = await withdrawalEffects({ library, project, recordId });
  let next = project;
  if (next) {
    for (const { link } of effects.links) next = decideLink(next, link.id, "rejected", { decidedBy, rationale: RATIONALE }).project;
    for (const f of effects.facts) next = detachFromProject(next, { personId: f.personId, kind: f.kind, factId: f.factId, assertionIds: f.assertionIds });
  }
  for (const n of effects.notes) await unlinkNote({ library, noteRecordId: n.role === "entry" ? recordId : n.recordId, decidedBy });
  for (const x of effects.scans) await unlinkIndexEntry({ library, indexRecordId: x.indexRecordId, decidedBy });
  const ended = {
    links: effects.links.map(({ link, personaName, personName }) => ({ personId: link.personId, personaId: link.personaId, status: link.status, personaName, personName })),
    facts: effects.facts.map(({ personId, kind, factId, label, assertionIds, stances }) => ({ personId, kind, factId, label, assertionIds, stances })),
    notes: effects.notes.map(({ noteRecordId, entryRecordId, notePersonaId, entryPersonaId, label, role }) => ({ noteRecordId, entryRecordId, notePersonaId, entryPersonaId, label, role })),
    scans: effects.scans.map(({ indexRecordId, recordId: r, label, role }) => ({ indexRecordId, recordId: r, label, role })),
  };
  await markWithdrawn({ library, recordId, reason, ended, decidedBy });
  return { project: next, effects };
}

/**
 * What Restore can bring back (read-only; PR #43 review, a): what withdrawing ended, as remembered on the mark, that
 * nothing has changed since. { reason, withdrawnAt, links: [{ key, ...ended link, line }], facts: [{ key, ..., line }],
 * notes: [{ key, ..., line }], changed: n (ended things not offered: the person, fact or other record is gone or was
 * decided again since) }. Without a project, links and attachments are not offered (they count as changed only if
 * there is a project to look at).
 */
export async function restorable({ library, project = null, recordId }) {
  const mark = await withdrawalOf(library, recordId);
  if (!mark) throw new Error("that record is not withdrawn");
  const ended = mark.normalizedValue.ended ?? { links: [], facts: [], notes: [] };
  const out = { reason: mark.normalizedValue.reason ?? "", withdrawnAt: mark.createdAt, links: [], facts: [], notes: [], scans: [], changed: 0 };
  if (project) {
    const people = new Set((project.people ?? []).map((p) => p.id));
    for (const [i, l] of ended.links.entries()) {
      const now = currentLinkFor(project, l.personId, l.personaId);
      if (!people.has(l.personId) || now?.status !== "rejected" || now.rationale !== RATIONALE) { out.changed += 1; continue; }
      out.links.push({ key: `link:${i}`, ...l, line: l.status === "accepted" ? `The link of ${l.personaName} to ${l.personName}` : `The waiting match of ${l.personaName} with ${l.personName}` });
    }
    for (const [i, f] of ended.facts.entries()) {
      const { fact } = factOf(project, f.personId, f.kind, f.factId);
      const ref = fact ? factRefOf(f.personId, f.kind, f.factId) : null;
      const back = fact ? f.assertionIds.filter((id) => !(fact.assertionIds ?? []).includes(id) && (project.conclusionEvidence ?? []).some((e) => isEntryOf(e, ref, id) && e.detachedAt)) : [];
      if (!back.length) { out.changed += 1; continue; }
      out.facts.push({ key: `fact:${i}`, ...f, assertionIds: back, line: `Its evidence on ${factLabel(project, f) ?? f.label}` });
    }
  }
  const nl = await noteLinks(library);
  for (const [i, n] of ended.notes.entries()) {
    const other = n.noteRecordId === recordId ? n.entryRecordId : n.noteRecordId;
    const there = await library.records.getRecord(other);
    if (!there || await withdrawalOf(library, other) || nl.entryOf.has(n.noteRecordId)) { out.changed += 1; continue; }
    out.notes.push({ key: `note:${i}`, ...n, line: n.role === "note" ? `The link of the note ${n.label} to this entry` : `Its link, as a note, to the entry ${n.label}` });
  }
  const sl = await scanLinks(library);
  for (const [i, x] of (ended.scans ?? []).entries()) {
    const other = x.role === "scan" ? x.recordId : x.indexRecordId;
    if (!await library.records.getRecord(other) || await withdrawalOf(library, other) || sl.scanOf.has(x.indexRecordId)) { out.changed += 1; continue; }
    out.scans.push({ key: `scan:${i}`, ...x, line: x.role === "scan" ? `Its link, as an Archives index entry, to its scan ${x.label}` : `The link of the Archives index entry ${x.label} to this record` });
  }
  return out;
}

/**
 * USER ACTION: Restore a withdrawn record, and bring back the ended links, attachments and note links whose `key`s
 * are in `bringBack` (from restorable; each one ticked by the researcher). Returns { project, brought: { links, facts,
 * notes } } (counts). Without a project, only note links can come back.
 */
export async function restoreRecord({ library, project = null, recordId, bringBack = [], decidedBy = "user" }) {
  const keys = new Set(bringBack);
  const offer = keys.size ? await restorable({ library, project, recordId }) : { links: [], facts: [], notes: [], scans: [] };
  await markRestored({ library, recordId, decidedBy });
  const brought = { links: 0, facts: 0, notes: 0, scans: 0 };
  for (const n of offer.notes.filter((x) => keys.has(x.key))) {
    await linkNote({ library, noteRecordId: n.noteRecordId, entryRecordId: n.entryRecordId, notePersonaId: n.notePersonaId, entryPersonaId: n.entryPersonaId, decidedBy });
    brought.notes += 1;
  }
  for (const x of offer.scans.filter((y) => keys.has(y.key))) {
    await linkIndexEntry({ library, indexRecordId: x.indexRecordId, recordId: x.recordId, decidedBy });
    brought.scans += 1;
  }
  let next = project;
  if (next) {
    for (const l of offer.links.filter((x) => keys.has(x.key))) {
      const now = currentLinkFor(next, l.personId, l.personaId);
      next = (l.status === "accepted" ? decideLink(next, now.id, "accepted", { decidedBy, rationale: RESTORED }) : reopenLink(next, now.id, { decidedBy, rationale: RESTORED })).project;
      brought.links += 1;
    }
    for (const f of offer.facts.filter((x) => keys.has(x.key))) {
      for (const id of f.assertionIds) next = attachToProject(next, { personId: f.personId, kind: f.kind, factId: f.factId, assertionId: id, stance: f.stances?.[id] ?? "supports" });
      brought.facts += 1;
    }
  }
  return { project: next, brought };
}
