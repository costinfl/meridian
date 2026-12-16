import { addConclusionEvidence } from "./conclusions.js";
import { NOTE_PROPERTIES, fromJdn } from "../evidence/index.js";
import { factDateOf, formatFactDate, rangeEnd, rangeEndFields, checkRange } from "../models/factDate.js";

// Evidence on the timeline (P6.T5): which assertions back a timeline fact, where they were read, and attaching a
// confirmed assertion to a fact. A fact is identified like the legacy conversion does: "<personId>#birth",
// "<personId>#death", or "<personId>#<event|period|group>:<factId>".

import { FACT_KINDS, ARRAY_OF, factRefOf, factOf, isEntryOf } from "./attachedEvidence.js";
export { FACT_KINDS, factRefOf, detachableIds, detachedEvidenceOf, detachFromProject } from "./attachedEvidence.js";

/** Where an assertion was read: { assertion, subject (persona or record), record, region, page, copy, source }. */
export async function provenanceOf(library, assertion) {
  const persona = assertion.subjectType === "persona" ? await library.records.getPersona(assertion.subjectId) : null;
  const record = persona ? await library.records.getRecord(persona.recordId) : assertion.subjectType === "record" ? await library.records.getRecord(assertion.subjectId) : null;
  const region = assertion.citation?.regionId ? await library.pages.getRegion(assertion.citation.regionId) : null;
  const page = region ? await library.pages.getPage(region.pageId) : null;
  const copy = page ? await library.copies.get(page.copyId) : null;
  const sourceId = copy?.sourceId ?? assertion.citation?.sourceId ?? null;
  const source = sourceId ? await library.sources.get(sourceId) : null;
  const object = assertion.objectPersonaId ? await library.records.getPersona(assertion.objectPersonaId) : null;
  return { assertion, persona, record, region, page, copy, source, object };
}

/** The assertions of a fact (fact.assertionIds, latest versions) with their provenance. */
export async function factEvidence(library, fact) {
  const all = (await Promise.all((fact?.assertionIds ?? []).map((id) => library.assertions.get(id)))).filter(Boolean);
  const superseded = new Set(all.map((a) => a.supersedesId).filter(Boolean));
  return Promise.all(all.filter((a) => !superseded.has(a.id)).map((a) => provenanceOf(library, a)));
}

/** Confirmed assertions about personas whose name matches `query`, with provenance, for "Attach evidence…". */
export async function searchConfirmedEvidence(library, query, { limit = 40 } = {}) {
  const out = [];
  for (const persona of await library.records.searchPersonas(query)) {
    const own = await library.assertions.listCurrentBySubject(persona.id);
    const rec = await library.assertions.listCurrentBySubject(persona.recordId);
    for (const a of [...own, ...rec]) {
      if (a.status !== "confirmed" || NOTE_PROPERTIES.includes(a.property) || out.some((x) => x.assertion.id === a.id)) continue;   // a note link is not evidence of a fact
      out.push(await provenanceOf(library, a));
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Pure: the project with `assertionId` attached to the fact (once) and a conclusionEvidence entry. */
export function attachToProject(project, { personId, kind, factId = null, assertionId, stance = "supports" }) {
  const { fact } = factOf(project, personId, kind, factId);
  if (!fact) throw new Error("that fact no longer exists");
  const withId = (f) => (f.assertionIds ?? []).includes(assertionId) ? f : { ...f, assertionIds: [...(f.assertionIds ?? []), assertionId] };
  const people = project.people.map((p) => {
    if (p.id !== personId) return p;
    if (kind === "birth" || kind === "death") return { ...p, [kind]: withId(p[kind]) };
    return { ...p, [ARRAY_OF[kind]]: p[ARRAY_OF[kind]].map((f) => (f.id === factId ? withId(f) : f)) };
  });
  const ref = factRefOf(personId, kind, factId);
  // attached again after a detach: the same entry, live again (one trail entry per fact and assertion)
  const earlier = (project.conclusionEvidence ?? []).find((e) => isEntryOf(e, ref, assertionId) && e.detachedAt);
  if (earlier) {
    return { ...project, people, conclusionEvidence: project.conclusionEvidence.map((e) => {
      if (e !== earlier) return e;
      const { detachedAt, ...live } = e;   // eslint-disable-line no-unused-vars
      return live;
    }) };
  }
  return addConclusionEvidence({ ...project, people }, { conclusion: { kind: "fact", id: ref }, assertionId, stance }).project;
}

/**
 * USER ACTION: attach a confirmed assertion to a timeline fact. Returns the new project: the fact's
 * `assertionIds` gains the id (once), and `conclusionEvidence` records that it supports (or contradicts) the fact.
 * The fact's own values are not changed. Only CONFIRMED evidence can be attached.
 */
export async function attachAssertionToFact({ library, project, personId, kind, factId = null, assertionId, stance = "supports" }) {
  const assertion = await library.assertions.get(assertionId);
  if (!assertion) throw new Error("that evidence no longer exists");
  if (assertion.status !== "confirmed") throw new Error("only confirmed evidence can be attached to a fact; confirm it first");
  return attachToProject(project, { personId, kind, factId, assertionId, stance });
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

/**
 * "Use the record's date" (reviewer decision, 2026-12-15): among a fact's attached confirmed assertions, the newest
 * date precise to a day or month in the fact's year. Returned as { year, month, day, calendar, text, assertionId }
 * when it would add to (or differ from) the fact's own date; else null. Nothing changes until the researcher clicks.
 * @param {{ fact, assertions: object[] }} a   assertions: the attached ones (e.g. from factEvidence(...).assertion)
 */
export function dateOfferFor({ fact, assertions }) {
  const own = factDateOf(fact);
  if (own.year == null) return null;
  const dated = (assertions ?? []).filter((a) => a?.status === "confirmed")
    .map((a) => ({ a, d: preciseDateOf(a.normalizedValue) }))
    .filter(({ d }) => d && d.year === own.year)
    .sort((x, y) => (x.a.createdAt < y.a.createdAt ? 1 : x.a.createdAt > y.a.createdAt ? -1 : 0));
  const best = dated[0];
  if (!best) return null;
  const { d } = best;
  if (own.month === d.month && (own.day ?? null) === (d.day ?? null) && own.calendar === d.calendar) return null;   // already the fact's date
  if (own.day != null && d.day == null && own.month === d.month) return null;                                       // the fact is more precise
  return { ...d, text: formatFactDate(d), assertionId: best.a.id };
}

/**
 * The same offer for each end of a role or group (PR #29 review, b): [{ which: "start" | "end", ...offer }], for an
 * end whose year a record's day or month falls in. An offer that would put the start after the end is left out.
 */
export function rangeDateOffersFor({ item, assertions }) {
  const out = [];
  for (const which of ["start", "end"]) {
    const offer = dateOfferFor({ fact: rangeEnd(item, which), assertions });
    if (!offer) continue;
    const next = { ...item, ...rangeEndFields(which, offer) };
    if (!checkRange({ start: rangeEnd(next, "start"), end: rangeEnd(next, "end") }).ok) continue;
    out.push({ which, ...offer });
  }
  return out;
}

/**
 * "Go back to the year only" (PR #36 review, a): the fact's day or month came from a record that is now detached
 * (a detached assertion gives exactly that date) and no attached one still gives it. For a fact: [{ which: null,
 * year, text }]; for a role or group (range: true), one per end. Nothing changes until the researcher clicks.
 */
export function yearOnlyOffersFor({ item, range = false, detached = [], attached = [] }) {
  const same = (own, a) => { const d = preciseDateOf(a?.normalizedValue); return !!d && d.year === own.year && d.month === own.month && (d.day ?? null) === (own.day ?? null) && d.calendar === own.calendar; };
  const out = [];
  for (const which of range ? ["start", "end"] : [null]) {
    const own = which ? rangeEnd(item, which) : factDateOf(item);
    if (own.year == null || own.month == null) continue;
    if (!detached.some((a) => same(own, a)) || attached.some((a) => same(own, a))) continue;
    out.push({ which, year: own.year, text: formatFactDate(own) });
  }
  return out;
}
