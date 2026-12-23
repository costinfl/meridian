/*
 * The marriage and the divorce of a couple (feature review, round 1, 2026-12-21). They are stored once, on the family,
 * and derived as an event on both partners' timelines (families.js). This module changes them: `patchFact` and
 * `removeFact` change a fact wherever it lives, so a caller that knows a fact as (person, kind, id) need not care;
 * `joinOffer` / `joinCoupleEvents` turn the separate "Marries …" events a project already has into the couple's one
 * fact, only when the researcher asks (I6). Pure functions on the project object.
 */
import { COUPLE_FACTS, coupleFactId, coupleFactOf, coupleLabel, withFamilies } from "./families.js";
import { citationsOf } from "./project.js";
import { formatFactDate, factDateFields } from "./factDate.js";

const ARRAY_OF = { event: "events", period: "periods", group: "groups" };
const DERIVED = ["id", "label", "type", "familyId", "spouseId"];   // what the derived event adds to the stored fact

/** "<familyId>#marriage" → { familyId, which }, else null (an ordinary event). */
export function coupleRef(factId) {
  const m = String(factId ?? "").match(/^(.+)#(marriage|divorce)$/);
  return m ? { familyId: m[1], which: m[2] } : null;
}

/** The couple's marriage or divorce as the event a timeline shows, seen from `personId` (also when it has no year). */
export function coupleEvent(project, familyId, which, personId = null) {
  const f = (project.families ?? []).find((x) => x.id === familyId);
  const fact = coupleFactOf(f, which);
  if (!fact) return null;
  const otherId = f.partner1Id === personId ? f.partner2Id : f.partner1Id;
  return { ...fact, id: coupleFactId(familyId, which), familyId, spouseId: otherId ?? null, type: which, label: coupleLabel(which, (project.people ?? []).find((p) => p.id === otherId)) };
}

/** Set the couple's marriage or divorce (null removes it). Returns the project with both timelines following. */
export function setCoupleFact(project, familyId, which, fact) {
  if (!COUPLE_FACTS.includes(which)) throw new Error(`not a fact of a couple: ${which}`);
  if (!(project.families ?? []).some((f) => f.id === familyId)) throw new Error("that couple no longer exists");
  let value = null;
  if (fact) {
    value = Object.fromEntries(Object.entries(fact).filter(([k, v]) => !DERIVED.includes(k) && v !== undefined));
    value = { ...value, assertionIds: value.assertionIds ?? [], preferredAssertionId: value.preferredAssertionId ?? null };
  }
  return withFamilies(project, project.families.map((f) => (f.id === familyId ? { ...f, [which]: value } : f)));
}

/** Change a fact, wherever it lives: a birth or death, a person's event, role or group, or the couple's. */
export function patchFact(project, { personId, kind, factId = null }, fn) {
  const c = coupleRef(factId);
  if (c) {
    const fact = coupleFactOf((project.families ?? []).find((f) => f.id === c.familyId), c.which);
    return fact ? setCoupleFact(project, c.familyId, c.which, fn(fact)) : project;
  }
  return { ...project, people: (project.people ?? []).map((p) => {
    if (p.id !== personId) return p;
    if (kind === "birth" || kind === "death") return { ...p, [kind]: fn(p[kind] ?? {}) };
    return { ...p, [ARRAY_OF[kind]]: (p[ARRAY_OF[kind]] ?? []).map((x) => (x.id === factId ? fn(x) : x)) };
  }) };
}

/** Remove a person's event, role, group, or media pin, or the couple's fact (from both timelines). */
export function removeFact(project, { personId, arrayKey, factId }) {
  const c = coupleRef(factId);
  if (c) return setCoupleFact(project, c.familyId, c.which, null);
  return { ...project, people: (project.people ?? []).map((p) => (p.id === personId ? { ...p, [arrayKey]: (p[arrayKey] ?? []).filter((x) => x.id !== factId) } : p)) };
}

/** The family of two spouses, or null. */
export const familyOfCouple = (project, a, b) => (project.families ?? []).find((f) => (f.partner1Id === a && f.partner2Id === b) || (f.partner1Id === b && f.partner2Id === a)) ?? null;

/* ---------- joining the events a project already has ---------- */

const words = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1);
const VERBS = { marriage: /^\s*(marries|married|marriage( of| to| with)?|weds|se casatoreste( cu)?|casatori[ae]( cu)?|cununi[ae]( cu)?)\b/i, divorce: /^\s*(divorces|divorced( from)?|divorce( from| of)?|divort(eaza)?( de)?)\b/i };
const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "");

/**
 * Can this event of `person` be the couple's marriage (or divorce)? Its label names the spouse (two of their names, or
 * their only one); or the label names nobody and the person has just one spouse.
 */
export function eventIsOfCouple(event, which, person, spouse) {
  if (!event || event.familyId || String(event.type ?? "").toLowerCase() !== which || !spouse) return false;
  const label = plain(event.label);
  const said = VERBS[which].test(label) ? label.replace(VERBS[which], "") : "";   // the name after "Marries"
  const names = new Set(words(spouse.name).filter((w) => w !== "b"));
  const hits = [...new Set(words(said || label))].filter((w) => names.has(w)).length;
  if (hits >= Math.min(2, names.size) && hits > 0) return true;
  const only = (person.spouseIds ?? []).length === 1;
  if (!only) return false;
  const others = words(said);
  return !others.length || hits > 0;   // "Marriage", or the first name alone; not "Marries" somebody else
}

/**
 * The events of both partners that can be joined into the couple's fact, with the fact it already has first.
 * `parseDate` (gedcom.js) reads the raw date of a family imported before the couple had facts, when no event shows it.
 * @returns {{ familyId, which, items: { key, personId, eventId, who, fact, date, place }[] } | null}  null: nothing to join
 */
export function joinOffer(project, familyId, which = "marriage", { parseDate = null } = {}) {
  const f = (project.families ?? []).find((x) => x.id === familyId);
  if (!f?.partner1Id || !f.partner2Id) return null;
  const byId = new Map((project.people ?? []).map((p) => [p.id, p]));
  const item = (key, who, fact, rest = {}) => ({ key, personId: null, eventId: null, who, fact, date: Number.isInteger(fact.year) ? formatFactDate(fact, { both: false }) : "", place: String(fact.place ?? "").trim(), ...rest });
  const found = [];
  for (const [me, other] of [[f.partner1Id, f.partner2Id], [f.partner2Id, f.partner1Id]]) {
    const p = byId.get(me);
    for (const e of p?.events ?? []) if (eventIsOfCouple(e, which, p, byId.get(other))) found.push(item(`${me}|${e.id}`, p.name, e, { personId: me, eventId: e.id }));
  }
  const own = coupleFactOf(f, which);
  const raw = !own && f[which] && (f[which].date || f[which].placeText || f[which].citations?.length) ? f[which] : null;
  // the raw text of an earlier import: its dated marriage is on the timelines too, unless those events were changed since
  const rawYear = raw && parseDate ? parseDate(raw.date)?.year ?? null : null;
  const known = raw && found.some((i) => i.fact.year === rawYear || rawYear == null) && (!raw.placeText || found.some((i) => i.place === raw.placeText)) && (!raw.citations?.length || found.some((i) => i.fact.citations?.length));
  if (raw && !(found.length && (known || !parseDate))) {
    const { date, placeText, ...rest } = raw;
    found.push(item("file", "the imported file", { ...rest, ...factDateFields(parseDate?.(date) ?? {}), place: placeText ?? "" }));
  }
  if (!found.length) return null;
  return { familyId, which, items: own ? [item("couple", "the couple", own), ...found] : found };
}

/** How many couples have events that could be joined (for the export dialog). */
export const couplesToJoin = (project) => (project.families ?? []).filter((f) => COUPLE_FACTS.some((w) => joinOffer(project, f.id, w)?.items.some((i) => i.eventId))).length;

const DATE_KEYS = ["year", "month", "day", "calendar", "qualifier", "yearTo"];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null).map((k) => [k, o[k]]));

/**
 * USER ACTION: join the chosen events into the couple's fact. `keys`: which items (all by default); `dateKey` and
 * `placeKey`: whose date and place to use (the first that has one by default). What was not used is kept in the note.
 * Citations and attached evidence of all are kept, once each; verified only when every one was. Assertions are not
 * touched (I1): their ids and the conclusionEvidence trail move to the couple's fact.
 */
export function joinCoupleEvents(project, { familyId, which = "marriage", keys = null, dateKey = null, placeKey = null }, opts = {}) {
  const offer = joinOffer(project, familyId, which, opts);
  const items = (offer?.items ?? []).filter((i) => i.key === "couple" || !keys || keys.includes(i.key));
  if (!items.some((i) => i.key !== "couple")) throw new Error("nothing to join");
  const dated = items.find((i) => i.key === dateKey && i.date) ?? items.find((i) => i.date);
  const placed = items.find((i) => i.key === placeKey && i.place) ?? items.find((i) => i.place);
  const uniq = (list) => [...new Set(list.filter(Boolean))];
  const also = uniq(items.flatMap((i) => [i.date && i.date !== dated?.date ? i.date : "", i.place && i.place !== placed?.place ? i.place : ""]));
  const note = uniq(items.map((i) => String(i.fact.note ?? "").trim())).concat(also.length ? [`Also recorded: ${also.join("; ")}`] : []).join("\n");
  const seen = new Set();
  const citations = items.flatMap((i) => citationsOf(i.fact)).filter((c) => { const k = JSON.stringify([c.sourceId, c.page ?? "", c.text ?? "", c.pageId ?? ""]); return !seen.has(k) && seen.add(k); })
    .filter((c, _, all) => c.page || c.text || c.pageId || c.quality != null || !all.some((d) => d !== c && d.sourceId === c.sourceId));   // a bare source beside a citation of it says nothing
  const color = items.map((i) => i.fact.color).find(Boolean) ?? null;
  const fromRecordId = items.map((i) => i.fact.fromRecordId).find(Boolean);
  const fact = {
    ...pick(dated?.fact ?? {}, DATE_KEYS), ...(placed ? { place: placed.place } : {}), note, color,
    sourceId: citations[0]?.sourceId ?? null, ...(citations.length ? { citations } : {}),
    verified: items.every((i) => i.fact.verified), ...(items.every((i) => i.fact.weakChecked) ? { weakChecked: true } : {}),
    assertionIds: uniq(items.flatMap((i) => i.fact.assertionIds ?? [])),
    preferredAssertionId: items.map((i) => i.fact.preferredAssertionId).find(Boolean) ?? null,
    ...(fromRecordId ? { fromRecordId } : {}),
  };
  const gone = new Map(items.filter((i) => i.eventId).map((i) => [`${i.personId}#event:${i.eventId}`, i]));
  const ref = coupleFactId(familyId, which);
  const drop = (p) => { const ids = new Set(items.filter((i) => i.personId === p.id).map((i) => i.eventId)); return ids.size ? { ...p, events: p.events.filter((e) => !ids.has(e.id)) } : p; };
  let next = { ...project, people: project.people.map(drop), ...movedRefs(project, (id) => (gone.has(id) ? ref : id)) };
  next = setCoupleFact(next, familyId, which, fact);
  return next;
}

/** The evidence trail and proof notes with their fact references renamed; one entry per fact and assertion. */
export function movedRefs(project, rename) {
  const seen = new Map();
  const conclusionEvidence = [];
  for (const e of project.conclusionEvidence ?? []) {
    const id = e.conclusion?.kind === "fact" ? rename(e.conclusion.id) : null;
    const moved = id && id !== e.conclusion.id ? { ...e, conclusion: { ...e.conclusion, id } } : e;
    if (!id) { conclusionEvidence.push(moved); continue; }
    const k = `${id}|${e.assertionId}`;
    if (!seen.has(k)) { seen.set(k, conclusionEvidence.length); conclusionEvidence.push(moved); }
    else if (conclusionEvidence[seen.get(k)].detachedAt && !moved.detachedAt) conclusionEvidence[seen.get(k)] = moved;   // attached on one of them: attached
  }
  const proofNotes = (project.proofNotes ?? []).map((n) => (n.subjects?.some((s) => s.kind === "fact" && rename(s.id) !== s.id) ? { ...n, subjects: n.subjects.map((s) => (s.kind === "fact" ? { ...s, id: rename(s.id) } : s)) } : n));
  const conflictChecks = project.conflictChecks?.map((c) => (c.conclusion?.kind === "fact" && rename(c.conclusion.id) !== c.conclusion.id ? { ...c, conclusion: { ...c.conclusion, id: rename(c.conclusion.id) } } : c));
  return { conclusionEvidence, proofNotes, ...(conflictChecks ? { conflictChecks } : {}) };
}

/** The couple's fact as an ordinary event of one partner (the other is deleted from the tree). */
export function asOwnEvent(fact, which, other, id = crypto.randomUUID()) {
  return { sourceId: null, color: null, ...fact, id, label: coupleLabel(which, other), type: which };
}
