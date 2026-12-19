/*
 * A stamp's or margin note's event on the timeline (reviewer decision, 2026-12-15). Once a note's person is accepted
 * for a person of the tree, Meridian offers to put the note's event on that person's timeline: a death fills an
 * empty death (or is attached to the one there, supporting or contradicting it); a marriage, adoption, divorce or
 * other event becomes a new event (or is attached to an event of the same kind within a year). Nothing is added
 * without a click: `addNoteFact` and `skipNoteFact` are USER ACTIONS. The note's date and place are confirmed by the
 * same click when they are still proposed (the button says so), and attached to the fact as its evidence.
 */
import { isAnnotationRegion, noteLinks, recordLabel, snapshotReader } from "../evidence/index.js";
import { currentLinks } from "./personaLinks.js";
import { attachToProject, preciseDateOf } from "./factEvidence.js";
import { putRecordFact } from "./recordFacts.js";

const DEATH_KINDS = new Set(["death", "burial"]);
const yearOf = (iso) => (iso ? Number(String(iso).slice(0, 4)) || null : null);
const cap = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);
export const noteFactKey = (recordId, personId) => `${recordId}>${personId}`;

const factsOf = (person) => [person.birth, person.death, ...(person.events ?? []), ...(person.periods ?? []), ...(person.groups ?? [])].filter(Boolean);

/**
 * What can be added from the notes whose person is accepted for someone of the tree: [{ key, personId, personName,
 * personaId, recordId, kind, year, place, label, action: "fill-death"|"new-event"|"attach", factKind, factId, stance,
 * assertionIds, needsConfirm }]. Leaves out skipped notes, and notes whose date or place is already attached to a
 * fact of the person (or whose event was added from them).
 */
export async function noteFactOffers({ library: lib, project }) {
  // read once (large-library performance, 2026-12-19): from one snapshot, not several reads per accepted link
  const library = lib.searchIndex ? snapshotReader(await lib.searchIndex.snapshot({ includeWithdrawn: true })) : lib;
  const skips = new Set(project?.settings?.noteFactSkips ?? []);
  const people = new Map((project?.people ?? []).map((p) => [p.id, p]));
  const { entryOf } = await noteLinks(library);
  const out = [];
  for (const link of currentLinks(project ?? {}).filter((l) => l.status === "accepted")) {
    const person = people.get(link.personId);
    const persona = person && (await library.records.getPersona(link.personaId));
    const record = persona && (await library.records.getRecord(persona.recordId));
    if (!record) continue;
    const region = record.regionIds?.[0] ? await library.pages.currentRegion(record.regionIds[0]) : null;   // a box switched to a stamp counts
    if (!isAnnotationRegion(region) && !entryOf.has(record.id)) continue;            // only stamps and margin notes
    const key = noteFactKey(record.id, person.id);
    if (skips.has(key)) continue;
    const current = (await library.assertions.listCurrentBySubject(record.id)).filter((a) => a.status !== "rejected");
    const dateA = current.find((a) => a.property === "event.date") ?? null;
    const placeA = current.find((a) => a.property === "event.place") ?? null;
    const year = yearOf(dateA?.normalizedValue?.earliest) ?? yearOf(record.event?.earliest);
    if (!year) continue;                                                              // nothing to put on a timeline
    // the day and month, when the note's date is that precise, go onto the timeline fact too (in its calendar)
    const precise = preciseDateOf(dateA?.normalizedValue ?? record.event);
    const date = precise && precise.year === year ? { month: precise.month, day: precise.day, calendar: precise.calendar } : null;
    const assertionIds = [dateA, placeA].filter(Boolean).map((a) => a.id);
    const facts = factsOf(person);
    if (facts.some((f) => f.fromRecordId === record.id || (f.assertionIds ?? []).some((id) => assertionIds.includes(id)))) continue;
    let entryText = "";
    if (entryOf.has(record.id)) {
      const entry = await library.records.getRecord(entryOf.get(record.id));
      if (entry) entryText = `${entry.kind}${entry.event?.earliest ? ` of ${yearOf(entry.event.earliest)}` : ""}`;
    }
    const base = {
      key, personId: person.id, personName: person.name, personaId: persona.id, recordId: record.id, kind: record.kind, year, date,
      place: placeA?.originalValue ?? "", assertionIds, needsConfirm: [dateA, placeA].some((a) => a?.status === "proposed"),
      label: `${cap(record.kind)} (${entryText ? `stamp on the ${entryText}` : "stamp or margin note"})`,
      noteLabel: recordLabel(record, [persona]),
    };
    if (DEATH_KINDS.has(record.kind)) {
      if (!person.death?.year) out.push({ ...base, action: "fill-death", factKind: "death" });
      else out.push({ ...base, action: "attach", factKind: "death", factId: null, stance: Math.abs(person.death.year - year) <= 0 ? "supports" : "contradicts", existingYear: person.death.year });
    } else {
      const same = (person.events ?? []).find((e) => e.type === record.kind && Number.isFinite(e.year) && Math.abs(e.year - year) <= 1);
      if (same) out.push({ ...base, action: "attach", factKind: "event", factId: same.id, stance: "supports", existingLabel: same.label, existingYear: same.year });
      else out.push({ ...base, action: "new-event", factKind: "event" });
    }
  }
  return out;
}

/** USER ACTION: put the offered note event on the person's timeline (see the header). Returns the new project. */
export async function addNoteFact({ library, project, offer, decidedBy = "user" }) {
  for (const id of offer.assertionIds) {
    const a = await library.assertions.get(id);
    if (a?.status === "proposed") await library.assertions.confirmAssertion(id, { decidedBy });
    else if (a?.status === "rejected") throw new Error("a value of this note was rejected; correct it first");
  }
  let next = project, factId = offer.factId ?? null;
  // the fill and the new event are shared with "Add Birth from this record" (recordFacts.js)
  if (offer.action === "fill-death" || offer.action === "new-event") {
    const put = putRecordFact(project, { personId: offer.personId, factKind: offer.action === "fill-death" ? "death" : "event", year: offer.year, date: offer.date,
      place: offer.place, label: offer.label, kind: offer.kind, recordId: offer.recordId });
    next = put.project; factId = put.factId ?? factId;
  }
  for (const assertionId of offer.assertionIds) {
    next = attachToProject(next, { personId: offer.personId, kind: offer.factKind, factId, assertionId, stance: offer.stance ?? "supports" });
  }
  return next;
}

/** USER ACTION: do not offer this note's event for this person again. */
export function skipNoteFact(project, key) {
  const cur = new Set(project.settings?.noteFactSkips ?? []);
  cur.add(key);
  return { ...project, settings: { ...(project.settings ?? {}), noteFactSkips: [...cur] } };
}
