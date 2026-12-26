/*
 * Possible conflicts between a fact and what the records say (feature review, round 2, 2026-12-23). Pure and computed
 * each time (I6, I7): nothing here is a decision. Only confirmed values are compared, from records attached to the
 * fact or accepted for the person:
 *   Birth   birth records and "born" (the dates cannot both be true); a baptism before the birth; a stated age whose
 *           birth year is more than AGE_SLACK years away
 *   Death   death records and "died"; a burial before the death
 *   others  the records attached to that fact, whose date lies outside the fact's dates
 *   places  only when both are linked to the gazetteer and neither is inside the other
 * What the researcher says about a record (supports, contradicts, not a conflict) is kept in `conflictChecks`, with a
 * print of the two values: when either changes, the question comes back.
 */
import { currentLinks } from "./personaLinks.js";
import { factRefOf, isEntryOf } from "./attachedEvidence.js";
import { attachToProject } from "./factEvidence.js";
import { patchFact } from "../models/coupleFacts.js";
import { relativesFor, relativesIndex } from "./recordRelatives.js";
import { factsInOrder } from "../models/personFacts.js";
import { displayName } from "../models/project.js";
import { factDateOf, qualifierOf, rangeEnd } from "../models/factDate.js";
import { daysInMonth, fromJdn, fromStatedAge, toJdn } from "../evidence/domain/fuzzyDate.js";
import { linkedPlaceId } from "../evidence/domain/placeLink.js";
import { editDistance, searchKey } from "../evidence/domain/normalize.js";

export const AGE_SLACK = 3;   // years; ages in old registers were often rounded
const LEGACY_METHOD = "legacy-import";   // a person made from the timeline's own facts: not a record (legacyFacts.js)
const BIRTH_KINDS = ["baptism", "birth"], DEATH_KINDS = ["death", "burial"];

/* ---------- dates as days ---------- */

const yearSpan = (a, b = a) => [toJdn(a, 1, 1, "gregorian"), toJdn(b, 12, 31, "julian")];   // a year alone does not say its calendar
const usable = (y) => Number.isInteger(y) && y >= 1 && y <= 9998;
function partsSpan({ year, month, day, calendar }) {
  if (!usable(year)) return null;
  if (month == null) return yearSpan(year);
  const from = toJdn(year, month, day ?? 1, calendar);
  return [from, day != null ? from : from + daysInMonth(year, month, calendar) - 1];
}
/** The days a fact's date covers, [first, last]; null when it has none. "before" and "after" are open. */
export function spanOfFact(item) {
  if (item?.start != null || item?.end != null) {
    const a = partsSpan(rangeEnd(item, "start")), b = partsSpan(rangeEnd(item, "end"));
    return a || b ? [a?.[0] ?? -Infinity, b?.[1] ?? Infinity] : null;
  }
  const span = partsSpan(factDateOf(item)), q = qualifierOf(item), y = item?.year;
  if (!span || !q) return span;
  if (q.qualifier === "before") return [-Infinity, span[1]];
  if (q.qualifier === "after") return [span[0], Infinity];
  return q.qualifier === "between" ? [span[0], usable(q.yearTo) ? yearSpan(q.yearTo)[1] : Infinity] : yearSpan(Math.max(1, y - 5), y + 5);
}
/** The years a fact covers when its date says no more than years, [first, last]; else null. */
function yearsOfFact(item) {
  if (item?.start != null || item?.end != null) return item.startMonth == null && item.endMonth == null ? [item.start ?? -Infinity, item.end ?? Infinity] : null;
  const y = item?.year, q = qualifierOf(item);
  if (!Number.isInteger(y) || factDateOf(item).month != null) return null;
  if (!q) return [y, y];
  return q.qualifier === "before" ? [-Infinity, y] : q.qualifier === "after" ? [y, Infinity] : q.qualifier === "between" ? [y, q.yearTo] : [y - 5, y + 5];
}
/** The days a record's date covers, and its years when it says no more; a year alone is widened to both calendars, as for a fact. */
function spanOfValue(fd) {
  if (!Number.isInteger(fd?.earliestDay) || !Number.isInteger(fd?.latestDay)) return null;
  if (fd.precision === "day" || fd.precision === "month") return { span: [fd.earliestDay, fd.latestDay], years: null };
  const cal = fd.calendar ?? "gregorian", early = cal === "julian" ? 13 : 0;
  return { span: [fd.earliestDay - early, fd.latestDay + 13 - early], years: [fromJdn(fd.earliestDay, cal).year, fromJdn(fd.latestDay, cal).year] };
}
const apart = (a, b) => a[0] > b[1] || b[0] > a[1];
const yearOfDay = (d) => (Number.isFinite(d) ? fromJdn(d, "gregorian").year : d);

/* ---------- the evidence, read once ---------- */

/** What the comparison reads of a library snapshot, once for every fact and person. */
export function weighIndex(snapshot) {
  const relatives = relativesIndex(snapshot);
  const map = (list) => new Map((list ?? []).map((x) => [x.id, x]));
  const status = new Map((snapshot?.decisions ?? []).map((d) => [d.assertionId, d.status]));
  const assertions = map(snapshot?.assertions), next = new Map(), bySubject = new Map();
  for (const a of assertions.values()) if (a.supersedesId) next.set(a.supersedesId, a.id);
  const statusOf = (a) => status.get(a.id) ?? a.status;
  for (const a of assertions.values()) {
    if (next.has(a.id) || statusOf(a) !== "confirmed") continue;
    if (!bySubject.has(a.subjectId)) bySubject.set(a.subjectId, []);
    bySubject.get(a.subjectId).push(a);
  }
  const boxNext = new Map();
  for (const r of snapshot?.regions ?? []) if (r.supersedesId) boxNext.set(r.supersedesId, r.id);
  return { relatives, records: map(snapshot?.records), personas: map(snapshot?.personas), assertions, next, statusOf, bySubject, boxNext,
    regions: map(snapshot?.regions), pages: map(snapshot?.pages), copies: map(snapshot?.copies), sources: map(snapshot?.sources) };
}
// a value corrected or linked to a place since: its newest version, when that is confirmed
function currentOf(idx, id) {
  let a = idx.assertions.get(id);
  for (let n = 0; a && idx.next.has(a.id) && n < 1000; n++) a = idx.assertions.get(idx.next.get(a.id));
  return a && idx.statusOf(a) === "confirmed" ? a : null;
}
const recordIdOf = (idx, a) => (!a ? null : a.subjectType === "record" ? a.subjectId : idx.personas.get(a.subjectId)?.recordId ?? null);
function whereOf(idx, record) {
  let id = record?.regionIds?.[0];
  for (let n = 0; idx.boxNext.has(id) && n < 1000; n++) id = idx.boxNext.get(id);
  const region = idx.regions.get(id), page = region && idx.pages.get(region.pageId), copy = page && idx.copies.get(page.copyId);
  return { open: page ? { copyId: page.copyId, pageId: page.id, regionId: region.id } : null,
    source: idx.sources.get(copy?.sourceId)?.title || copy?.fileName || "", page: page ? page.label || String((page.pageIndex ?? 0) + 1) : "" };
}

/* ---------- comparing ---------- */

const placeKeyOf = (text) => searchKey(String(text ?? "").split(",")[0]);   // as settings.placeLinks (resolve/profiles.js)
export function factPlaceId(project, item) {
  const id = item?.place ? project?.settings?.placeLinks?.[placeKeyOf(item.place)] : null;
  return id && id !== "none" ? id : null;
}

/** One confirmed value against the fact: { id, kind: date|place|age, text, span, placeId, conflict } or null: not comparable. */
function claimOf(idx, a, record, kind, fact) {
  const p = a.property;
  let what = null, rule = "same", span = null;
  if (kind === "birth") {
    if (p === "birth.date") what = "date";
    else if (p === "event.date" && BIRTH_KINDS.includes(record.kind)) { what = "date"; if (record.kind === "baptism") rule = "notBefore"; }
    else if (p === "age") what = "age";
    else if (p === "birth.place" || (p === "event.place" && BIRTH_KINDS.includes(record.kind))) what = "place";
  } else if (kind === "death") {
    if (p === "death.date") what = "date";
    else if (p === "event.date" && DEATH_KINDS.includes(record.kind)) { what = "date"; if (record.kind === "burial") rule = "notBefore"; }
    else if (p === "death.place" || (p === "event.place" && DEATH_KINDS.includes(record.kind))) what = "place";
  } else if (p === "event.date") what = "date"; else if (p === "event.place") what = "place";
  if (!what) return null;
  const out = { id: a.id, kind: what, property: p, text: a.originalValue ?? "", span: null, placeId: null, conflict: false };
  if (what === "place") {
    out.placeId = linkedPlaceId(a);
    const mine = fact.placeId, up = (id) => fact.ancestors.get(id) ?? new Set();
    out.conflict = !!mine && !!out.placeId && mine !== out.placeId && !up(mine).has(out.placeId) && !up(out.placeId).has(mine);
    return out;
  }
  if (what === "age") {
    const event = record.event?.earliestDay != null ? record.event : (idx.bySubject.get(record.id) ?? []).find((x) => x.property === "event.date")?.normalizedValue;
    try { const r = fromStatedAge(a.normalizedValue, event); span = [r.earliestDay, r.latestDay]; } catch { return null; }
    out.born = [...new Set(span.map(yearOfDay))].join("–");
    out.text = `${a.originalValue || a.normalizedValue?.value}`;
    // counted in years: the birth years the age gives, against the fact's
    if (fact.span) { const [from, to] = fact.years ?? fact.span.map(yearOfDay); out.conflict = from - yearOfDay(span[1]) > AGE_SLACK || yearOfDay(span[0]) - to > AGE_SLACK; }
  } else {
    const v = spanOfValue(a.normalizedValue);
    if (!v) return null;
    span = v.span;
    // two dates that say only years are compared as years: the two calendars' years overlap by some days
    const [mine, theirs] = fact.years && v.years ? [fact.years, v.years] : [fact.span, span];
    if (fact.span) out.conflict = rule === "notBefore" ? theirs[1] < mine[0] : apart(mine, theirs);
  }
  out.span = span;
  return out;
}

const DATE_KEYS = ["year", "month", "day", "calendar", "qualifier", "yearTo", "start", "startMonth", "startDay", "startCalendar", "end", "endMonth", "endDay", "endCalendar"];
const clean = (claims) => claims.map((c) => [c.property, c.text, c.span?.map(String) ?? null, c.placeId]).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
const printOf = (item, placeId, claims) => JSON.stringify([DATE_KEYS.map((k) => item[k] ?? null), String(item.place ?? "").trim(), placeId ?? null, clean(claims)]);

const checkKey = (c) => `${c.conclusion?.kind}|${c.conclusion?.id}|${c.recordId}`;
const checksOf = (project) => new Map((project?.conflictChecks ?? []).map((c) => [checkKey(c), c]));

/**
 * What the records say about the facts of one person.
 * @param idx weighIndex(snapshot)
 * @param {{ ancestors?: Map<placeId, Set<placeId>> }} opts  the places above each place (placeAncestorsFor)
 * @returns {{ ref, personId, kind, factId, label, when, item, rows, open }[]}  facts with something to compare, in order;
 *   row: { recordId, kind, role, when, source, page, open, claims, assertionIds (attached), stance: supports |
 *   contradicts | null, decision: the check, conflict, state: "open" | "settled" | null, changed }
 *   open: how many records wait for a word
 */
export function weighPerson(idx, project, personId, { ancestors = new Map(), shared = null } = {}) {
  const ctx = shared ?? contextOf(project);
  const personas = (ctx.accepted.get(personId) ?? []).map((id) => idx.personas.get(id)).filter((p) => p && idx.records.has(p.recordId));
  const out = [];
  for (const f of factsInOrder(project, personId)) {
    const factId = f.kind === "birth" || f.kind === "death" ? null : f.item.id, ref = factRefOf(personId, f.kind, factId);
    const entries = ctx.entries.get(ref) ?? [];
    const rows = new Map();
    const row = (recordId) => { if (!rows.has(recordId)) rows.set(recordId, { recordId, claims: new Map(), attached: [] }); return rows.get(recordId); };
    const span = spanOfFact(f.item), years = yearsOfFact(f.item);
    const fact = { span, years, placeId: factPlaceId(project, f.item), ancestors };
    const take = (a) => {
      const record = idx.records.get(recordIdOf(idx, a));
      if (!record || a.normalizedValue?.legacyKey) return;
      const c = claimOf(idx, a, record, f.kind, fact);
      if (c) row(record.id).claims.set(a.id, c);
    };
    for (const e of entries) {
      const a = currentOf(idx, e.assertionId), recordId = recordIdOf(idx, a ?? idx.assertions.get(e.assertionId));
      if (!recordId || !idx.records.has(recordId)) continue;
      row(recordId).attached.push({ id: e.assertionId, now: a?.id ?? null, stance: e.stance ?? "supports" });
      if (a) take(a);
    }
    if (f.kind === "birth" || f.kind === "death") for (const p of personas) {
      const record = idx.records.get(p.recordId), own = idx.bySubject.get(p.id) ?? [];
      const main = f.kind === "birth" ? BIRTH_KINDS.includes(record.kind) && /child|subject/.test(p.role ?? "") : DEATH_KINDS.includes(record.kind) && /deceased|subject/.test(p.role ?? "");
      const said = own.some((a) => a.property === "birth.date");   // a stated birth is better than an age
      for (const a of own) if (a.property.startsWith(`${f.kind}.`) || (f.kind === "birth" && a.property === "age" && !said)) take(a);
      if (main) for (const a of idx.bySubject.get(record.id) ?? []) if (a.property === "event.date" || a.property === "event.place") take(a);
    }
    const list = [...rows.values()].map((r) => {
      const record = idx.records.get(r.recordId), claims = [...r.claims.values()], check = ctx.checks.get(`fact|${ref}|${r.recordId}`) ?? null;
      const conflict = claims.some((c) => c.conflict), print = printOf(f.item, fact.placeId, claims);
      const stance = r.attached.some((x) => x.stance === "contradicts") ? "contradicts" : r.attached.length ? "supports" : null;
      const holds = check && check.print === print && (check.decision === "none" ? stance !== "contradicts" : check.decision === stance);
      const state = holds ? "settled" : conflict ? (!check && stance === "contradicts" ? "settled" : "open") : check && stance === "contradicts" ? "open" : null;
      const mine = personas.filter((p) => p.recordId === r.recordId);
      const roles = mine.length ? mine : r.attached.map((x) => idx.personas.get(idx.assertions.get(x.id)?.subjectId)).filter(Boolean);
      return { recordId: r.recordId, kind: record.kind, role: [...new Set(roles.map((p) => p.role).filter(Boolean))].join(", "), names: [...new Set(roles.map((p) => p.nameAsWritten).filter(Boolean))],
        when: record.event?.asWritten || record.event?.earliest || "", day: record.event?.earliestDay ?? null, ...whereOf(idx, record),
        claims, attached: r.attached, stance, decision: check?.decision ?? null, conflict, state, changed: state === "open" && !!check && check.print !== print, print };
    }).sort((a, b) => (a.day ?? Infinity) - (b.day ?? Infinity) || (a.recordId < b.recordId ? -1 : 1));
    if (list.length) out.push({ ref, personId, kind: f.kind, factId, label: f.label, when: f.when, item: f.item, rows: list, open: list.filter((r) => r.state === "open").length });
  }
  return out;
}

function contextOf(project) {
  const accepted = new Map(), entries = new Map();
  for (const l of currentLinks(project)) if (l.status === "accepted" && l.method !== LEGACY_METHOD) accepted.set(l.personId, [...(accepted.get(l.personId) ?? []), l.personaId]);
  for (const e of project?.conclusionEvidence ?? []) if (e.conclusion?.kind === "fact" && !e.detachedAt) entries.set(e.conclusion.id, [...(entries.get(e.conclusion.id) ?? []), e]);
  return { accepted, entries, checks: checksOf(project), names: new Map((project?.people ?? []).map((p) => [p.id, p.name])) };
}

const wordsOf = (name) => searchKey(name).split(/[^\p{L}]+/u).filter((w) => w.length > 1);
const alike = (a, b) => a === b || (Math.max(a.length, b.length) >= 4 && editDistance(a, b, 1) <= 1);   // Ion, Ioan
/** A record person nobody linked yet, whose every name the tree's parent has too (or the other way round): the same name, not another parent. */
function sameName(written, parent) {
  const a = wordsOf(written), b = wordsOf(parent), inside = (x, y) => x.length > 0 && x.every((w) => y.some((z) => alike(w, z)));
  return inside(a, b) || inside(wordsOf(String(parent ?? "").replace(/\(.*\)/, "")), a);
}

/** A claim in words: "12 March 1851", "aged 27, so born 1849–1850". */
export const claimText = (c) => (c.kind === "age" ? `aged ${c.text}, so born ${c.born}` : c.text || "not written");

/** A child's tie to a parent, as conclusions and checks name it. */
export const parentRef = (childId, parentId) => ({ kind: "parent", id: `${childId}>${parentId}` });

/**
 * Records that name another father or mother than the tree has, for one child:
 * [{ ref, childId, parentId, slot, recordId, otherName, kind, when, source, page, open, state, print, text }]
 */
export function weighParents(idx, project, childId, { shared = null } = {}) {
  const ctx = shared ?? contextOf(project), out = [], byRecord = new Map();
  for (const id of ctx.accepted.get(childId) ?? []) {
    const p = idx.personas.get(id);
    if (p && idx.records.has(p.recordId)) byRecord.set(p.recordId, [...(byRecord.get(p.recordId) ?? []), p]);
  }
  for (const [recordId, myPersonas] of byRecord) {
    for (const n of relativesFor(idx.relatives, project, { personId: childId, recordId, myPersonas }).notes) {
      if (n.kind !== "conflict" || n.childId !== childId || !n.parentId || n.proposed) continue;
      if (!n.linked && sameName(n.otherName, ctx.names.get(n.parentId))) continue;
      const record = idx.records.get(recordId), ref = parentRef(childId, n.parentId), print = JSON.stringify([n.parentId, n.otherPersonaId, n.otherName]);
      const check = ctx.checks.get(`parent|${ref.id}|${recordId}`);
      out.push({ ref, childId, parentId: n.parentId, slot: n.slot, recordId, otherName: n.otherName, kind: record.kind, when: record.event?.asWritten || record.event?.earliest || "",
        ...whereOf(idx, record), print, state: check?.print === print ? "settled" : "open", text: n.text });
    }
  }
  return out;
}

/** Every open question of the project, by person: [{ personId, person, facts: [weighPerson…], parents: [weighParents…] }]. */
export function openConflicts(idx, project, opts = {}) {
  const shared = contextOf(project), out = [], couples = new Set();
  // people without an accepted record or an attached one have nothing to compare
  const withEntries = new Set([...shared.entries.keys()].map((ref) => ref.split("#")[0]));
  const partners = new Map((project?.families ?? []).filter((f) => withEntries.has(f.id)).flatMap((f) => [[f.partner1Id, 1], [f.partner2Id, 1]]));
  for (const p of project?.people ?? []) {
    if (!shared.accepted.has(p.id) && !withEntries.has(p.id) && !partners.has(p.id)) continue;
    const facts = weighPerson(idx, project, p.id, { ...opts, shared }).filter((f) => f.open && !couples.has(f.ref));
    for (const f of facts) if (f.item.familyId) couples.add(f.ref);   // a couple's marriage: once
    const parents = weighParents(idx, project, p.id, { shared }).filter((t) => t.state === "open");
    if (facts.length || parents.length) out.push({ personId: p.id, person: displayName(p), facts, parents });
  }
  return out;
}
export const countConflicts = (list) => list.reduce((n, p) => n + p.facts.length + p.parents.length, 0);

/** The gazetteer places the project's facts and the confirmed values are linked to, with those above each: Map id → Set. */
export async function placeAncestorsFor(library, idx, project) {
  const want = new Set(Object.values(project?.settings?.placeLinks ?? {}).filter((id) => id && id !== "none"));
  if (!want.size || !library?.places) return new Map();
  const seen = new Set();
  for (const list of idx.bySubject.values()) for (const a of list) { const id = linkedPlaceId(a); if (id) seen.add(id); }
  if (!seen.size) return new Map();
  const parents = new Map(), queue = new Set([...want, ...seen]);
  for (const id of queue) {   // a Set takes what is added while it is walked
    const up = (await library.places.parentEdgesOf(id)).map((e) => e.parentId);
    parents.set(id, up); up.forEach((x) => queue.add(x));
  }
  const out = new Map();
  for (const id of [...want, ...seen]) {
    const above = new Set(), stack = [...parents.get(id)];
    while (stack.length) { const x = stack.pop(); if (above.has(x) || x === id) continue; above.add(x); stack.push(...(parents.get(x) ?? [])); }
    out.set(id, above);
  }
  return out;
}

/* ---------- the researcher's word (USER ACTIONS, pure) ---------- */

const putCheck = (project, check) => ({ ...project, conflictChecks: [...(project.conflictChecks ?? []).filter((c) => checkKey(c) !== checkKey(check)), check] });
const withStance = (project, ref, ids, stance) => ({ ...project, conclusionEvidence: project.conclusionEvidence.map((e) => (isEntryOf(e, ref) && !e.detachedAt && ids.has(e.assertionId) ? { ...e, stance } : e)) });

/**
 * Say what a record is to a fact: "supports" | "contradicts" | "none" (not a conflict). Supports and contradicts attach
 * the record's compared values (contradicts: the ones that disagree); "none" takes off what was attached as
 * contradicting. Returns { project, done }; undoMark(project, done) puts back exactly this.
 */
export function markRecord(project, fact, row, decision, at = new Date().toISOString()) {
  if (!["supports", "contradicts", "none"].includes(decision)) throw new Error(`unknown decision: ${decision}`);
  const { ref, personId, kind, factId } = fact, target = { personId, kind, factId };
  const attachedNow = new Map(row.attached.map((x) => [x.now ?? x.id, x.id]));   // newest version → the id attached
  const clash = row.claims.filter((c) => c.conflict), chosen = decision === "none" ? [] : decision === "contradicts" && clash.length ? clash : row.claims;
  const ids = chosen.map((c) => attachedNow.get(c.id) ?? c.id);
  const touched = new Set([...ids, ...row.attached.map((x) => x.id)]);
  const done = { target, ref, recordId: row.recordId, ids: [...touched], attached: row.attached.map((x) => x.id),
    entries: (project.conclusionEvidence ?? []).filter((e) => isEntryOf(e, ref) && touched.has(e.assertionId)),
    check: (project.conflictChecks ?? []).find((c) => checkKey(c) === `fact|${ref}|${row.recordId}`) ?? null };
  let next = project;
  for (const id of ids) if (!done.attached.includes(id)) next = attachToProject(next, { ...target, assertionId: id, stance: decision });
  if (decision === "supports") next = withStance(next, ref, touched, "supports");
  if (decision === "contradicts") next = withStance(next, ref, new Set(ids.length ? ids : done.attached), "contradicts");
  if (decision === "none") {
    const off = new Set(row.attached.filter((x) => x.stance === "contradicts").map((x) => x.id));
    if (off.size) {
      next = { ...patchFact(next, target, (f) => ({ ...f, assertionIds: (f.assertionIds ?? []).filter((id) => !off.has(id)) })),
        conclusionEvidence: next.conclusionEvidence.map((e) => (isEntryOf(e, ref) && off.has(e.assertionId) ? { ...e, detachedAt: at } : e)) };
    }
  }
  return { project: putCheck(next, { conclusion: { kind: "fact", id: ref }, recordId: row.recordId, decision, print: row.print, at }), done };
}

export function undoMark(project, done) {
  const { target, ref, ids, attached, entries, check, recordId } = done;
  const touched = new Set(ids);
  let next = patchFact(project, target, (f) => ({ ...f, assertionIds: [...(f.assertionIds ?? []).filter((id) => !touched.has(id) || attached.includes(id)), ...attached.filter((id) => !(f.assertionIds ?? []).includes(id))] }));
  const before = new Map(entries.map((e) => [e.assertionId, e]));
  const mine = (e) => isEntryOf(e, ref) && touched.has(e.assertionId);
  next = { ...next, conclusionEvidence: (next.conclusionEvidence ?? []).filter((e) => !mine(e) || before.has(e.assertionId)).map((e) => (mine(e) ? before.get(e.assertionId) : e)) };
  const checks = (next.conflictChecks ?? []).filter((c) => checkKey(c) !== `fact|${ref}|${recordId}`);
  return { ...next, conflictChecks: check ? [...checks, check] : checks };
}

/** "Not a conflict" for a parent tie; undone with unmarkParent. */
export const markParent = (project, tie, at = new Date().toISOString()) => putCheck(project, { conclusion: tie.ref, recordId: tie.recordId, decision: "none", print: tie.print, at });
export const unmarkParent = (project, tie) => ({ ...project, conflictChecks: (project.conflictChecks ?? []).filter((c) => checkKey(c) !== `${tie.ref.kind}|${tie.ref.id}|${tie.recordId}`) });

/**
 * From the fact editor: one attached value supports or contradicts the fact. Kept with a print of the two values when
 * they can be compared, as markRecord does; a fact or value that cannot be compared only gets the stance.
 */
export function sayStance(idx, project, { personId, kind, factId = null, assertionId, stance }, opts) {
  const ref = factRefOf(personId, kind, factId), next = withStance(project, ref, new Set([assertionId]), stance);
  const row = weighPerson(idx, next, personId, opts).find((f) => f.ref === ref)?.rows.find((r) => r.attached.some((x) => x.id === assertionId));
  return row?.claims.length ? putCheck(next, { conclusion: { kind: "fact", id: ref }, recordId: row.recordId, decision: row.stance, print: row.print, at: new Date().toISOString() }) : next;
}
