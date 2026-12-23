// Which evidence is attached to a timeline fact, and detaching it (PR #36). Pure, no evidence-library imports, so
// the board can read it while rendering. A fact is identified like the legacy conversion does: "<personId>#birth",
// "<personId>#death", or "<personId>#<event|period|group>:<factId>"; a couple's marriage or divorce, stored on their
// family (models/coupleFacts.js), is "<familyId>#marriage" from either partner.

import { coupleRef, coupleEvent, patchFact } from "../models/coupleFacts.js";
import { fromJdn } from "../evidence/domain/fuzzyDate.js";

export const FACT_KINDS = ["birth", "death", "event", "period", "group"];
export const ARRAY_OF = { event: "events", period: "periods", group: "groups" };

export function factRefOf(personId, kind, factId = null) {
  if (!FACT_KINDS.includes(kind)) throw new Error(`not a fact kind: ${kind}`);
  if (coupleRef(factId)) return factId;
  return kind === "birth" || kind === "death" ? `${personId}#${kind}` : `${personId}#${kind}:${factId}`;
}

export function factOf(project, personId, kind, factId) {
  const person = (project.people ?? []).find((p) => p.id === personId);
  if (!person) return { person: null, fact: null };
  const c = coupleRef(factId);
  if (c) return { person, fact: coupleEvent(project, c.familyId, c.which, personId) };
  const fact = kind === "birth" || kind === "death" ? person[kind] : (person[ARRAY_OF[kind]] ?? []).find((f) => f.id === factId);
  return { person, fact: fact ?? null };
}

/** A fact reference → { personId, kind, factId }; a couple's fact is given from one of its partners. */
export function factOfRef(project, ref) {
  const c = coupleRef(ref);
  if (c) {
    const f = (project.families ?? []).find((x) => x.id === c.familyId);
    return { personId: f?.partner1Id ?? f?.partner2Id ?? null, kind: "event", factId: ref };
  }
  const [personId, rest] = String(ref).split("#");
  const [kind, factId = null] = (rest ?? "").split(":");
  return { personId, kind, factId };
}

export const isEntryOf = (e, ref, assertionId) => e.conclusion?.kind === "fact" && e.conclusion.id === ref && (assertionId == null || e.assertionId === assertionId);

/** The ids attached to a fact with Attach and not detached since: the ones Detach is offered for. */
export function detachableIds(project, personId, kind, factId = null) {
  const ref = factRefOf(personId, kind, factId);
  const { fact } = factOf(project, personId, kind, factId);
  const on = new Set(fact?.assertionIds ?? []);
  return (project.conclusionEvidence ?? []).filter((e) => isEntryOf(e, ref) && !e.detachedAt && on.has(e.assertionId)).map((e) => e.assertionId);
}

/** The ids attached to a fact as contradicting it (conflicts, 2026-12-23). */
export function contradictingIds(project, personId, kind, factId = null) {
  const ref = factRefOf(personId, kind, factId);
  return (project?.conclusionEvidence ?? []).filter((e) => isEntryOf(e, ref) && !e.detachedAt && e.stance === "contradicts").map((e) => e.assertionId);
}

/** The evidence once attached to a fact and detached since, newest first: [{ assertionId, detachedAt, ... }]. */
export function detachedEvidenceOf(project, personId, kind, factId = null) {
  const ref = factRefOf(personId, kind, factId);
  return (project.conclusionEvidence ?? []).filter((e) => isEntryOf(e, ref) && e.detachedAt)
    .sort((x, y) => (x.detachedAt < y.detachedAt ? 1 : x.detachedAt > y.detachedAt ? -1 : 0));
}

/**
 * USER ACTION (pure): detach evidence from a timeline fact. The ids leave the fact's `assertionIds`; their
 * `conclusionEvidence` entries are kept, marked `detachedAt` (a trail, and "Attach again"). Only evidence attached
 * with Attach can be detached: the fact's own assertions (the legacy conversion) keep it in sync and stay.
 * Assertions are not touched (I1); the fact's own values are unchanged.
 */
export function detachFromProject(project, { personId, kind, factId = null, assertionIds, at = new Date().toISOString() }) {
  const { fact } = factOf(project, personId, kind, factId);
  if (!fact) throw new Error("that fact no longer exists");
  const can = new Set(detachableIds(project, personId, kind, factId));
  const ids = new Set((assertionIds ?? []).filter((id) => can.has(id)));
  if (!ids.size) throw new Error("nothing attached to detach");
  const ref = factRefOf(personId, kind, factId);
  const without = (f) => ({ ...f, assertionIds: (f.assertionIds ?? []).filter((id) => !ids.has(id)) });
  const conclusionEvidence = project.conclusionEvidence.map((e) => (isEntryOf(e, ref) && ids.has(e.assertionId) && !e.detachedAt ? { ...e, detachedAt: at } : e));
  return { ...patchFact(project, { personId, kind, factId }, without), conclusionEvidence };
}

/** The plain date of a FuzzyDate precise to a day or a month: { year, month, day, calendar }, else null. */
export function preciseDateOf(fd) {
  if (!fd || fd.earliestDay == null || fd.latestDay == null || !fd.calendar) return null;
  if (fd.precision !== "day" && fd.precision !== "month") return null;
  const a = fromJdn(fd.earliestDay, fd.calendar);
  if (fd.precision === "day") return fd.earliestDay === fd.latestDay ? { ...a, calendar: fd.calendar } : null;
  const b = fromJdn(fd.latestDay, fd.calendar);
  return a.year === b.year && a.month === b.month ? { year: a.year, month: a.month, day: null, calendar: fd.calendar } : null;
}
