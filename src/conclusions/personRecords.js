// Records on a person's lane (reviewer's choices, 2026-12-16): every record where a persona accepted for the person
// appears, in any role (their baptism, but also as father, witness, godparent), one mark per year. A record behind
// one of their facts (a fact's assertionIds hold an assertion about the record or one of its personas) is "used";
// the others are not used yet. Pure, read-only (I7).
import { currentLinks } from "./personaLinks.js";
import { fromJdn } from "../evidence/domain/fuzzyDate.js";

/** The facts of a person with a label: [{ label, assertionIds }]. */
export function factsOf(person) {
  if (!person) return [];
  const out = [];
  if (person.birth) out.push({ label: "Birth", assertionIds: person.birth.assertionIds ?? [] });
  if (person.death) out.push({ label: "Death", assertionIds: person.death.assertionIds ?? [] });
  for (const e of person.events ?? []) out.push({ label: e.label || e.type || "Event", assertionIds: e.assertionIds ?? [] });
  for (const p of person.periods ?? []) out.push({ label: p.label || "Role", assertionIds: p.assertionIds ?? [] });
  for (const g of person.groups ?? []) out.push({ label: g.label || "Group", assertionIds: g.assertionIds ?? [] });
  return out.filter((f) => f.assertionIds.length);
}

/**
 * @param snapshot  library.searchIndex.snapshot() (records, personas, assertions, regions, pages)
 * @param project   for project.personaLinks and the people's facts
 * @param personIds the people on the board
 * @returns {{ [personId]: { marks: object[], undated: number, count: number } }}
 *   mark: { id, year, used (every record used), records: [{ recordId, kind, when, role, used: [fact label], open }] }
 */
export function personRecordsFor(snapshot, project, personIds) {
  const out = {};
  if (!snapshot || !project) return out;
  const want = new Set(personIds);
  const personaById = new Map((snapshot.personas ?? []).map((p) => [p.id, p]));
  const records = new Map((snapshot.records ?? []).map((r) => [r.id, r]));
  const assertions = new Map((snapshot.assertions ?? []).map((a) => [a.id, a]));
  const regions = new Map((snapshot.regions ?? []).map((r) => [r.id, r])), pages = new Map((snapshot.pages ?? []).map((p) => [p.id, p]));
  // the record an assertion is about (its own subject, or a persona of it)
  const recordOfAssertion = (a) => (!a ? null : a.subjectType === "record" ? a.subjectId : a.subjectType === "persona" ? personaById.get(a.subjectId)?.recordId ?? null : null);
  const people = new Map((project.people ?? []).map((p) => [p.id, p]));
  // record ids per person: the personas accepted for them (current links only)
  const roles = new Map();   // personId → Map(recordId → [persona accepted for them])
  for (const l of currentLinks(project)) {
    if (l.status !== "accepted" || !want.has(l.personId)) continue;
    const persona = personaById.get(l.personaId);
    if (!persona || !records.has(persona.recordId)) continue;
    if (!roles.has(l.personId)) roles.set(l.personId, new Map());
    const m = roles.get(l.personId);
    m.set(persona.recordId, [...(m.get(persona.recordId) ?? []), persona]);
  }
  for (const [personId, byRecord] of roles) {
    // which facts of the person rest on which record
    const usedBy = new Map();
    for (const f of factsOf(people.get(personId))) {
      for (const id of f.assertionIds) {
        const rid = recordOfAssertion(assertions.get(id));
        if (!rid) continue;
        if (!usedBy.has(rid)) usedBy.set(rid, []);
        if (!usedBy.get(rid).includes(f.label)) usedBy.get(rid).push(f.label);
      }
    }
    const years = new Map();
    let undated = 0;
    for (const [recordId, ps] of byRecord) {
      const rec = records.get(recordId);
      const day = rec.event?.earliestDay ?? rec.eventEarliestDay;
      if (!Number.isInteger(day)) { undated++; continue; }
      const year = fromJdn(day, "gregorian").year;
      const region = regions.get(rec.regionIds?.[0]), page = region ? pages.get(region.pageId) : null;
      if (!years.has(year)) years.set(year, []);
      years.get(year).push({
        recordId, kind: rec.kind, when: rec.event?.asWritten || rec.event?.earliest || String(year),
        role: [...new Set(ps.map((p) => p.role).filter(Boolean))].join(", "), names: [...new Set(ps.map((p) => p.nameAsWritten).filter(Boolean))],
        used: usedBy.get(recordId) ?? [], open: page ? { copyId: page.copyId, pageId: page.id, regionId: region.id } : null,
      });
    }
    const marks = [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, recs]) => ({
      id: `prec:${personId}:${year}`, year, used: recs.every((r) => r.used.length), records: recs.sort((a, b) => String(a.when).localeCompare(String(b.when))),
    }));
    out[personId] = { marks, undated, count: byRecord.size };
  }
  return out;
}
