/*
 * What a GEDCOM export says about people who may still be alive (feature review, round 1, 2026-12-21).
 *   "living" (default)  they stay as "Living", so the family links hold: no name, sex, dates, events, notes, citations
 *                       or images, and a neutral id
 *   "omit"              they are not in the file
 *   "full"              as everybody else
 * With the first two also go: the marriage and divorce of a couple with a living partner; records that are linked to a
 * living person too (a fact that rests on one stays, its citation keeps the source's title and the page number, without
 * the words or the image); and a whole-page image of a page that holds a living person's record. Names typed in the
 * notes, labels, sources or citations of others are not searched: the dialog says so. Pure.
 */
import { COUPLE_FACTS, coupleFactId, coupleFactOf } from "./models/families.js";
import { eventIsOfCouple } from "./models/coupleFacts.js";

export const LIVING_MODES = ["living", "omit", "full"];

export function withholdLiving({ people, families = [], evidence = null }, livingIds, mode = "living") {
  const living = new Set(livingIds);
  if (mode === "full" || !living.size) return { people, families, evidence };
  const byId = new Map(people.map((p) => [p.id, p]));
  // neutral ids that no one else has
  const taken = new Set(people.map((p) => String(p.id).toUpperCase())), alias = new Map();
  let n = 0;
  if (mode === "living") for (const p of people) if (living.has(p.id)) { do n++; while (taken.has(`LIVING${n}`)); alias.set(p.id, `living${n}`); }
  const to = (id) => (!id || !living.has(id) ? id ?? null : alias.get(id) ?? null);

  const livingCouple = (f) => living.has(f.partner1Id) || living.has(f.partner2Id);
  const goneFacts = new Set(families.filter(livingCouple).flatMap((f) => COUPLE_FACTS.map((w) => coupleFactId(f.id, w))));
  const outFamilies = families.map((f) => {
    if (!livingCouple(f) && !f.children.some((c) => living.has(c.personId))) return f;
    const { marriage, divorce, ...rest } = f;
    return { ...rest, partner1Id: to(f.partner1Id), partner2Id: to(f.partner2Id), children: f.children.map((c) => ({ ...c, personId: to(c.personId) })).filter((c) => c.personId),
      ...(livingCouple(f) ? { marriage: null } : { marriage, ...(divorce ? { divorce } : {}) }) };
  });

  const outPeople = [];
  for (const p of people) {
    const two = p.adoptiveParents && { ...p.adoptiveParents, fatherId: to(p.adoptiveParents.fatherId), motherId: to(p.adoptiveParents.motherId) };
    const links = { fatherId: to(p.fatherId), motherId: to(p.motherId), spouseIds: (p.spouseIds ?? []).map(to).filter(Boolean), ...(two ? { adoptiveParents: two } : {}) };
    if (living.has(p.id)) {
      if (mode === "living") outPeople.push({ id: alias.get(p.id), name: "Living", withheld: true, sex: "U", birth: {}, death: {}, events: [], periods: [], groups: [], media: [], ...links });
      continue;
    }
    const spouses = (p.spouseIds ?? []).filter((id) => living.has(id)).map((id) => byId.get(id)).filter(Boolean);
    // the marriage to a living spouse, from the couple or as a separate event
    const events = (p.events ?? []).filter((e) => !goneFacts.has(e.id) && !spouses.some((s) => COUPLE_FACTS.some((w) => eventIsOfCouple(e, w, p, s))));
    outPeople.push({ ...p, ...links, events });
  }
  return { people: outPeople, families: outFamilies, evidence: evidence ? withholdEvidence(evidence, { living, to, families }) : evidence };
}

const isWhole = (box) => !box || (box.x0 <= 0 && box.y0 <= 0 && box.x1 >= 1 && box.y1 >= 1);

/** The records about living people, linked to them or behind one of their facts, and their pages; `theirs(ref)`: is it a fact of theirs? */
export function livingRecords(evidence, living, families = []) {
  const records = new Set(), pages = new Set();
  const mark = (c) => { if (c.recordId) records.add(c.recordId); if (c.pageId) pages.add(c.pageId); };
  for (const id of living) for (const r of evidence.linkedRecords?.[id] ?? []) { records.add(r.recordId); mark(r.citation); }
  const theirs = (ref) => living.has(ref.split("#")[0]) || families.some((f) => ref.startsWith(`${f.id}#`) && (living.has(f.partner1Id) || living.has(f.partner2Id)) && COUPLE_FACTS.some((w) => coupleFactOf(f, w)));
  for (const [ref, list] of Object.entries(evidence.factCitations ?? {})) if (theirs(ref)) list.forEach(mark);
  return { records, pages, theirs };
}

function withholdEvidence(evidence, { living, to, families }) {
  const { records, pages, theirs } = livingRecords(evidence, living, families);

  const imageOf = new Map((evidence.images ?? []).map((i) => [i.key, i]));
  const kept = new Set();
  const citation = (c) => {
    if (records.has(c.recordId)) return { ...c, text: "", page: c.pageOnly ?? "", imageKey: null };
    const image = imageOf.get(c.imageKey);
    if (image && isWhole(image.box) && pages.has(image.pageId)) return { ...c, imageKey: null };
    if (image) kept.add(c.imageKey);
    return c;
  };
  const factCitations = Object.fromEntries(Object.entries(evidence.factCitations ?? {}).filter(([ref]) => !theirs(ref)).map(([ref, list]) => [ref, list.map(citation)]));
  const linkedRecords = Object.fromEntries(Object.entries(evidence.linkedRecords ?? {}).filter(([id]) => !living.has(id)).map(([id, list]) => [id, list.map((r) => ({
    ...r, ...(records.has(r.recordId) ? { shared: true } : {}), linkedPersonIds: (r.linkedPersonIds ?? []).map(to).filter(Boolean), citation: citation(r.citation),
  }))]));
  return { ...evidence, factCitations, linkedRecords, images: (evidence.images ?? []).filter((i) => kept.has(i.key)) };
}
