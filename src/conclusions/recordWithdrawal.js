// Withdraw a record (reviewer's choices, 2026-12-17): a record read by mistake or read twice is taken out of every
// list. What it is used for is shown first (links to people in the tree, evidence attached to timeline facts, note
// links); withdrawing ends those (kept in their history) and marks the record (src/evidence/withdrawal.js). The
// timeline facts themselves stay. Restore brings the record back only: links and attachments are made again by hand.

import { markWithdrawn, markRestored, noteLinks, unlinkNote, recordLabel } from "../evidence/index.js";
import { currentLinks, decideLink } from "./personaLinks.js";
import { ARRAY_OF, detachFromProject, detachableIds, factOf } from "./attachedEvidence.js";
import { displayName } from "../models/project.js";

const RATIONALE = "Record withdrawn";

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
      if (!byFact.has(key)) byFact.set(key, { ...ref, label: factLabel(project, ref), assertionIds: [] });
      byFact.get(key).assertionIds.push(e.assertionId);
    }
    facts.push(...[...byFact.values()].filter((f) => f.label));
  }
  const notes = [];
  const nl = await noteLinks(library);
  const labelOf = async (id) => { const r = await library.records.getRecord(id); return r ? recordLabel(r, await library.records.personasOf(id)) : "a record"; };
  if (nl.entryOf.has(recordId)) notes.push({ recordId: nl.entryOf.get(recordId), label: await labelOf(nl.entryOf.get(recordId)), role: "entry" });
  for (const noteId of nl.notesOf.get(recordId) ?? []) notes.push({ recordId: noteId, label: await labelOf(noteId), role: "note" });
  const count = (status) => assertions.filter((a) => a.status === status && a.property !== "withdrawn" && a.property !== "noteOn" && a.property !== "noteSubjectOf").length;
  return { label: recordLabel(record, personas), links, facts, notes, confirmed: count("confirmed"), proposed: count("proposed") };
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
  await markWithdrawn({ library, recordId, reason, decidedBy });
  return { project: next, effects };
}

/** USER ACTION: Restore a withdrawn record. Only the record comes back; links and attachments are made again by hand. */
export async function restoreRecord({ library, recordId, decidedBy = "user" }) {
  return markRestored({ library, recordId, decidedBy });
}
