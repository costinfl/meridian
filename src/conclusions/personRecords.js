// Records on a person's lane (reviewer's choices, 2026-12-16): every record where a persona accepted for the person
// appears, in any role (their baptism, but also as father, witness, godparent), one mark per year. A record behind
// one of their facts (a fact's assertionIds hold an assertion about the record or one of its personas) is "used";
// the others are not used yet. Records of personas still waiting in Matches (candidate links) come apart, as
// `waiting` marks (shown in research mode only; review answer b on PR #34). Pure, read-only (I7).
import { currentLinks } from "./personaLinks.js";
import { detachableIds, detachedEvidenceOf, preciseDateOf, factRefOf } from "./attachedEvidence.js";
import { fromJdn } from "../evidence/domain/fuzzyDate.js";
import { regionResolver } from "../evidence/domain/regionVersions.js";
import { COUPLE_FACTS, coupleFactOf } from "../models/families.js";
import { familyOfCouple, joinOffer } from "../models/coupleFacts.js";
import { relativesIndex, relativesFor, spouseInRecord } from "./recordRelatives.js";

// Archives index entries (part C): a record saved from the index is on a page of an index copy (its mime type); its
// scan, when linked, is the index record's current `indexEntryOf` (src/evidence/indexScans.js)
const IDX_MIME = "application/vnd.meridian.idx-entry+json";   // = IDX_MIME in ./indexRecords.js

/** Every fact of a person with a label and how to open it: [{ label, kind, item, assertionIds }]. */
export function allFactsOf(person) {
  if (!person) return [];
  const out = [];
  if (person.birth?.year) out.push({ label: "Birth", kind: "birth", item: person.birth, assertionIds: person.birth.assertionIds ?? [] });
  if (person.death?.year) out.push({ label: "Death", kind: "death", item: person.death, assertionIds: person.death.assertionIds ?? [] });
  for (const e of person.events ?? []) out.push({ label: e.label || e.type || "Event", kind: "event", item: e, assertionIds: e.assertionIds ?? [] });
  for (const p of person.periods ?? []) out.push({ label: p.label || "Role", kind: "period", item: p, assertionIds: p.assertionIds ?? [] });
  for (const g of person.groups ?? []) out.push({ label: g.label || "Group", kind: "group", item: g, assertionIds: g.assertionIds ?? [] });
  return out;
}

/** The facts of a person that carry evidence: [{ label, assertionIds }]. */
export const factsOf = (person) => allFactsOf(person).filter((f) => f.assertionIds.length);

// which fact a record kind is most likely evidence for, as the person's role in it allows
const BIRTH_KINDS = ["baptism", "birth"], DEATH_KINDS = ["death", "burial"];
/**
 * The person's facts to offer for a record not used yet (review answer a on PR #34): the likely one first (their
 * birth for a baptism where they are the child, their death for a death or burial where they died, an event of the
 * record's kind in its year), then the rest.
 */
const PRINCIPAL = ["child", "groom", "bride", "deceased", "subject", "head"];
const cap = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);

/**
 * A fact the record can add when the person does not have it (reviewer's choices, 2026-12-16): Birth from a baptism
 * or birth where they are the child, Death from a death or burial where they died (when the person has none), a
 * Marriage event as groom or bride, an event of the record's kind in another principal role, when no event of that
 * kind is within a year. `roles`: the person's roles in the record; `date`/`place`: its current readings.
 * @returns {{ factKind, label, kind, year, date, place, assertionIds, needsConfirm } | null}
 */
export function recordFactOffer(person, { kind, roles, year, date = null, place = null, event = null }) {
  if (!person || year == null) return null;
  const has = (r) => roles.includes(r);
  const precise = preciseDateOf(date?.normalizedValue ?? event);   // no date reading: the record's own (as noteFacts)
  const y = precise?.year ?? year;
  let factKind = null, label = "";
  if (BIRTH_KINDS.includes(kind) && has("child")) { if (!person.birth?.year) { factKind = "birth"; label = "Birth"; } }
  else if (DEATH_KINDS.includes(kind) && has("deceased")) { if (!person.death?.year) { factKind = "death"; label = "Death"; } }
  else if (kind === "marriage" ? has("groom") || has("bride") : !BIRTH_KINDS.concat(DEATH_KINDS).includes(kind) && roles.some((r) => PRINCIPAL.includes(r))) {
    const same = (person.events ?? []).some((e) => e.type === kind && Number.isFinite(e.year) && Math.abs(e.year - y) <= 1);
    if (!same) { factKind = "event"; label = cap(kind); }
  }
  if (!factKind) return null;
  const vals = [date, place].filter(Boolean);
  return { factKind, label, kind, year: y, date: precise ? { month: precise.month, day: precise.day, calendar: precise.calendar } : null,
    place: place?.originalValue ?? "", assertionIds: vals.map((a) => a.id), needsConfirm: vals.some((a) => a.status === "proposed") };
}

/**
 * A marriage or divorce of two spouses of the tree is offered for the couple (feature review, round 1), so that it is
 * stored once: when the record's other spouse is accepted as their spouse, and the couple has none yet (nor separate
 * events waiting to be joined).
 */
export function forCouple(offer, project, personId, spouseId) {
  if (!offer || offer.factKind !== "event" || !COUPLE_FACTS.includes(offer.kind) || !spouseId) return offer;
  const f = familyOfCouple(project, personId, spouseId);
  return f && !coupleFactOf(f, offer.kind) && !joinOffer(project, f.id, offer.kind) ? { ...offer, familyId: f.id } : offer;
}

export function factChoicesFor(person, record, year) {
  const facts = allFactsOf(person);
  const role = String(record?.role ?? "");
  const likely = (f) => (BIRTH_KINDS.includes(record?.kind) && /child|subject/.test(role) && f.kind === "birth")
    || (DEATH_KINDS.includes(record?.kind) && /deceased|subject/.test(role) && f.kind === "death")
    || (f.kind === "event" && (f.item.type === record?.kind || Math.abs((f.item.year ?? 0) - year) <= 1) && !BIRTH_KINDS.concat(DEATH_KINDS).includes(record?.kind));
  return [...facts.filter(likely).map((f) => ({ ...f, suggested: true })), ...facts.filter((f) => !likely(f))];
}

/**
 * @param snapshot  library.searchIndex.snapshot() (records, personas, assertions, regions, pages)
 * @param project   for project.personaLinks and the people's facts
 * @param personIds the people on the board
 * @returns {{ [personId]: { marks: object[], undated: number, count: number } }}
 *   mark: { id, year, used (every record used), records: [{ recordId, kind, when, role, used: [fact label], open }] }
 */
export function personRecordsFor(snapshot, project, personIds, { waiting = true } = {}) {
  const out = {};
  if (!snapshot || !project) return out;
  const want = new Set(personIds);
  const personaById = new Map((snapshot.personas ?? []).map((p) => [p.id, p]));
  const records = new Map((snapshot.records ?? []).map((r) => [r.id, r]));
  const assertions = new Map((snapshot.assertions ?? []).map((a) => [a.id, a]));
  const regions = new Map((snapshot.regions ?? []).map((r) => [r.id, r])), latest = regionResolver(regions), pages = new Map((snapshot.pages ?? []).map((p) => [p.id, p]));
  // the record an assertion is about (its own subject, or a persona of it)
  const recordOfAssertion = (a) => (!a ? null : a.subjectType === "record" ? a.subjectId : a.subjectType === "persona" ? personaById.get(a.subjectId)?.recordId ?? null : null);
  const people = new Map((project.people ?? []).map((p) => [p.id, p]));
  // attached as contradicting a fact (conflicts, 2026-12-23): said apart from what a record is evidence for
  const against = new Set((project.conclusionEvidence ?? []).filter((e) => e.stance === "contradicts" && !e.detachedAt).map((e) => `${e.conclusion?.id}|${e.assertionId}`));
  let relIdx = null;   // read once, when a list is made (relatives from a record, 2026-12-17)
  const relIndex = () => (relIdx ??= relativesIndex(snapshot));
  // each record's current date and place readings (not superseded, not rejected), for "Add Birth from this record"
  const decisionOf = new Map((snapshot.decisions ?? []).map((d) => [d.assertionId, d.status]));
  const superseded = new Set((snapshot.assertions ?? []).map((a) => a.supersedesId).filter(Boolean));
  const readings = new Map();   // recordId → { date, place }
  for (const a of snapshot.assertions ?? []) {
    if (a.subjectType !== "record" || superseded.has(a.id) || (a.property !== "event.date" && a.property !== "event.place")) continue;
    const status = decisionOf.get(a.id) ?? a.status;
    if (status === "rejected") continue;
    const r = readings.get(a.subjectId) ?? {};
    r[a.property === "event.date" ? "date" : "place"] = { ...a, status };
    readings.set(a.subjectId, r);
  }
  // index entries and their scans (part C)
  const copies = new Map((snapshot.copies ?? []).map((c) => [c.id, c]));
  const indexRecords = new Set();
  for (const rec of records.values()) {
    const { region } = latest(rec.regionIds?.[0]), page = region ? pages.get(region.pageId) : null;
    if (copies.get(page?.copyId)?.mimeType === IDX_MIME) indexRecords.add(rec.id);
  }
  const scanOf = new Map();   // index record id → the scan record's label
  for (const a of snapshot.assertions ?? []) {
    if (a.property !== "indexEntryOf" || superseded.has(a.id) || !indexRecords.has(a.subjectId)) continue;
    if (a.normalizedValue?.recordId && records.has(a.normalizedValue.recordId)) scanOf.set(a.subjectId, a.originalValue || "the record read from it"); else scanOf.delete(a.subjectId);
  }
  // the personas of each record, for "also in it" (PR #35 review, b)
  const personasOf = new Map();
  for (const p of snapshot.personas ?? []) { if (!personasOf.has(p.recordId)) personasOf.set(p.recordId, []); personasOf.get(p.recordId).push(p); }
  // record ids per person: the personas accepted for them (current links only)
  const roles = new Map();     // personId → Map(recordId → [persona accepted for them])
  const pending = new Map();   // personId → Map(recordId → [persona waiting for them in Matches])
  for (const l of currentLinks(project)) {
    if (!want.has(l.personId) || (l.status !== "accepted" && !(waiting && l.status === "candidate"))) continue;
    const persona = personaById.get(l.personaId);
    if (!persona || !records.has(persona.recordId)) continue;
    const into = l.status === "accepted" ? roles : pending;
    if (!into.has(l.personId)) into.set(l.personId, new Map());
    const m = into.get(l.personId);
    m.set(persona.recordId, [...(m.get(persona.recordId) ?? []), persona]);
  }
  const yearOf = (rec) => { const day = rec.event?.earliestDay ?? rec.eventEarliestDay; return Number.isInteger(day) ? fromJdn(day, "gregorian").year : null; };
  // the other people of the record, as written: "Maria (godmother)"
  const othersOf = (recordId, ps) => {
    const mine = new Set(ps.map((p) => p.id));
    return [...new Set((personasOf.get(recordId) ?? []).filter((p) => !mine.has(p.id) && p.nameAsWritten)
      .map((p) => `${p.nameAsWritten}${p.role ? ` (${p.role})` : ""}`))];
  };
  const entry = (recordId, ps, year, used) => {
    const rec = records.get(recordId);
    const { region, history } = latest(rec.regionIds?.[0]), page = region ? pages.get(region.pageId) : null;   // a corrected box: its newest version
    return { recordId, kind: rec.kind, when: rec.event?.asWritten || rec.event?.earliest || (year == null ? "no date" : String(year)),
      role: [...new Set(ps.map((p) => p.role).filter(Boolean))].join(", "), names: [...new Set(ps.map((p) => p.nameAsWritten).filter(Boolean))],
      others: othersOf(recordId, ps),
      used, open: page ? { copyId: page.copyId, pageId: page.id, regionId: region.id } : null, boxCorrected: history.length > 0,
      ...(indexRecords.has(recordId) ? { fromIndex: true, scan: scanOf.get(recordId) ?? null } : {}) };
  };
  for (const personId of new Set([...roles.keys(), ...pending.keys()])) {
    const byRecord = roles.get(personId) ?? new Map();
    // which facts of the person rest on which record
    // usedFacts: per record, the facts with the ids of it that Detach may take off (attached with Attach; PR #36)
    const usedBy = new Map(), usedFactsBy = new Map(), usedInBy = new Map(), onceBy = new Map(), againstBy = new Map();   // usedInBy: every fact, detachable or not
    // the trail (PR #36 review, b): facts this record was evidence for and was detached from
    for (const f of allFactsOf(people.get(personId))) {
      const factId = f.kind === "birth" || f.kind === "death" ? null : f.item.id;
      for (const e of detachedEvidenceOf(project, personId, f.kind, factId)) {
        const rid = recordOfAssertion(assertions.get(e.assertionId));
        if (!rid) continue;
        if (!onceBy.has(rid)) onceBy.set(rid, []);
        if (!onceBy.get(rid).includes(f.label)) onceBy.get(rid).push(f.label);
      }
    }
    // facts whose evidence records are all Archives index entries (part C): "birth", "death", or the fact's id
    const indexOnly = [];
    for (const f of factsOf(people.get(personId))) {
      const rids = f.assertionIds.map((id) => recordOfAssertion(assertions.get(id))).filter(Boolean);
      if (rids.length && rids.every((rid) => indexRecords.has(rid))) indexOnly.push({ key: f.kind === "birth" || f.kind === "death" ? f.kind : f.item.id, label: f.label });
    }
    for (const f of factsOf(people.get(personId))) {
      const factId = f.kind === "birth" || f.kind === "death" ? null : f.item.id;
      const can = new Set(detachableIds(project, personId, f.kind, factId));
      for (const id of f.assertionIds) {
        const rid = recordOfAssertion(assertions.get(id));
        if (!rid) continue;
        if (!usedBy.has(rid)) { usedBy.set(rid, []); usedFactsBy.set(rid, []); }
        if (!usedBy.get(rid).includes(f.label)) usedBy.get(rid).push(f.label);
        if (against.size && against.has(`${factRefOf(personId, f.kind, factId)}|${id}`)) againstBy.set(rid, [...new Set([...(againstBy.get(rid) ?? []), f.label])]);
        usedInBy.set(rid, (usedInBy.get(rid) ?? new Set()).add(factId ?? f.kind));
        if (!can.has(id)) continue;
        const uf = usedFactsBy.get(rid);
        let one = uf.find((x) => x.kind === f.kind && x.factId === factId);
        if (!one) { one = { label: f.label, kind: f.kind, factId, assertionIds: [] }; uf.push(one); }
        one.assertionIds.push(id);
      }
    }
    // every record as an entry (with its year and day; undated: null), in date order, undated last
    const dayOf = (rid) => { const r = records.get(rid); const d = r.event?.earliestDay ?? r.eventEarliestDay; return Number.isInteger(d) ? d : null; };
    const byDate = (a, b) => (a.day == null) - (b.day == null) || (a.day ?? 0) - (b.day ?? 0) || String(a.when).localeCompare(String(b.when));
    const list = [...byRecord].map(([recordId, ps]) => { const year = yearOf(records.get(recordId)); const used = usedBy.get(recordId) ?? [];
      const addOffer = used.length ? null : forCouple(recordFactOffer(people.get(personId), { kind: records.get(recordId).kind, roles: ps.map((p) => p.role), year, event: records.get(recordId).event ?? null, ...(readings.get(recordId) ?? {}) }), project, personId, COUPLE_FACTS.includes(records.get(recordId).kind) ? spouseInRecord(relIndex(), project, { personId, recordId }) : null);
      const rel = relativesFor(relIndex(), project, { personId, recordId, myPersonas: ps });
      return { ...entry(recordId, ps, year, used), usedFacts: usedFactsBy.get(recordId) ?? [], usedIn: [...(usedInBy.get(recordId) ?? [])], contradicts: againstBy.get(recordId) ?? [], addOffer,
      relativeOffers: rel.offers, relativesPresent: rel.present, relativeNotes: rel.notes,
      onceUsed: (onceBy.get(recordId) ?? []).filter((l) => !(usedBy.get(recordId) ?? []).includes(l)), year, day: dayOf(recordId) }; }).sort(byDate);
    // waiting in Matches: a record already accepted for them is not shown twice
    const waitingList = [...(pending.get(personId) ?? [])].filter(([recordId]) => !byRecord.has(recordId))
      .map(([recordId, ps]) => { const year = yearOf(records.get(recordId)); return { ...entry(recordId, ps, year, []), year, day: dayOf(recordId), waiting: true }; }).sort(byDate);
    const toMarks = (entries, prefix, extra) => {
      const years = new Map();
      for (const e of entries) if (e.year != null) { if (!years.has(e.year)) years.set(e.year, []); years.get(e.year).push(e); }
      return [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, recs]) => ({
        id: `${prefix}:${personId}:${year}`, year, records: [...recs].sort((a, b) => String(a.when).localeCompare(String(b.when))), ...extra(recs),
      }));
    };
    const marks = toMarks(list, "prec", (recs) => ({ used: recs.every((r) => r.used.length) }));
    const waitingMarks = toMarks(waitingList, "pwait", () => ({ used: false, waiting: true }));
    out[personId] = { marks, waitingMarks, list, waitingList, undated: list.filter((e) => e.year == null).length, count: byRecord.size, indexOnly };
  }
  return out;
}
