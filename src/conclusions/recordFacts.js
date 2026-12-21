/*
 * A fact from a record (reviewer's choices, 2026-12-16): when a person's record gives a fact they do not have (Birth
 * from their baptism, Death, a Marriage or other event), one click adds it with the record's year, day and month when
 * known, and place, and attaches the record's date and place as its evidence (so Detach works on them). The values
 * still proposed are confirmed by the same click ("Confirm and add"). `addRecordFact` is a USER ACTION (I6).
 * The offer itself is pure: recordFactOffer in personRecords.js.
 */
import { attachToProject } from "./factEvidence.js";
import { factRefOf } from "./attachedEvidence.js";
import { coupleFactId } from "../models/families.js";
import { setCoupleFact, removeFact } from "../models/coupleFacts.js";
import { createEvent } from "../models/project.js";

// a record's day and month on a timeline fact (only the parts known)
export const dateFields = (d) => (d?.month ? { month: d.month, ...(d.day ? { day: d.day } : {}), calendar: d.calendar } : {});

/**
 * Pure: the project with the fact put on the person: birth or death filled (year, day and month, place, fromRecordId),
 * or a new event; with `familyId`, the couple's marriage or divorce. Returns { project, factId } (factId: the new event's id, null for birth and death).
 */
export function putRecordFact(project, { personId, factKind, year, date = null, place = "", label = "", kind = "note", recordId, factId: givenId = null, familyId = null }) {
  // a marriage of two spouses of the tree goes on the couple, so it is on both timelines (feature review, round 1)
  if (familyId) {
    const fact = { year, ...dateFields(date), ...(place ? { place } : {}), note: "", color: null, sourceId: null, verified: false, fromRecordId: recordId };
    return { project: setCoupleFact(project, familyId, kind, fact), factId: coupleFactId(familyId, kind) };
  }
  let factId = null;
  const people = project.people.map((p) => {
    if (p.id !== personId) return p;
    if (factKind === "birth" || factKind === "death") {
      const prev = p[factKind] ?? {};
      const { month, day, calendar, qualifier, yearTo, ...rest } = prev;   // eslint-disable-line no-unused-vars (the record's date is exact)
      return { ...p, [factKind]: { ...rest, year, ...dateFields(date), ...(place ? { place } : {}), fromRecordId: recordId } };
    }
    const ev = { ...createEvent({ year, ...(date ?? {}), label, type: kind, place }), ...(givenId ? { id: givenId } : {}), fromRecordId: recordId };
    factId = ev.id;
    return { ...p, events: [...(p.events ?? []), ev] };
  });
  return { project: { ...project, people }, factId };
}

/**
 * Pure: put the fact and attach the record's values. Returns { project, factId, before } where `before` is the
 * person's birth or death as it was (for undoRecordFact).
 */
export function applyRecordFact(project, { personId, recordId, offer, factId = null }) {
  const person = (project.people ?? []).find((p) => p.id === personId);
  if (!person) throw new Error("that person no longer exists");
  const before = offer.factKind === "birth" || offer.factKind === "death" ? person[offer.factKind] ?? null : null;
  const put = putRecordFact(project, { personId, recordId, ...offer, factId });
  let next = put.project;
  for (const assertionId of offer.assertionIds) next = attachToProject(next, { personId, kind: offer.factKind, factId: put.factId, assertionId });
  return { project: next, factId: put.factId, before };
}

/**
 * Pure: Undo of an added fact: the event goes, or the birth or death is as it was before; the evidence entries the
 * add wrote for it go too. Other changes made since are kept. The record's values stay confirmed.
 */
export function undoRecordFact(project, { personId, factKind, factId = null, before = null, assertionIds = [] }) {
  const ref = factRefOf(personId, factKind, factId);
  const ids = new Set(assertionIds);
  const next = factKind === "event" ? removeFact(project, { personId, arrayKey: "events", factId })
    : { ...project, people: project.people.map((p) => (p.id === personId ? { ...p, [factKind]: before ?? undefined } : p)) };
  const conclusionEvidence = (project.conclusionEvidence ?? []).filter((e) => !(e.conclusion?.kind === "fact" && e.conclusion.id === ref && ids.has(e.assertionId)));
  return { ...next, conclusionEvidence };
}

/** USER ACTION: add the offered fact (recordFactOffer) from the record to the person, its date and place attached. */
export async function addRecordFact({ library, project, personId, recordId, offer, decidedBy = "user" }) {
  if (!offer) throw new Error("nothing to add from this record");
  if (!(project.people ?? []).some((p) => p.id === personId)) throw new Error("that person no longer exists");
  for (const id of offer.assertionIds) {
    const a = await library.assertions.get(id);
    if (!a) throw new Error("a value of this record no longer exists");
    const status = a.status;   // effective: the decision merged
    if (status === "rejected") throw new Error("a value of this record was rejected; correct it first");
    if (status === "proposed") await library.assertions.confirmAssertion(id, { decidedBy });
  }
  return applyRecordFact(project, { personId, recordId, offer }).project;
}
