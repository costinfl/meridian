// Your records on the Local lane (reviewer's choices, 2026-12-16): a village Wikidata knows little about still has
// what you read in its registers. One mark per place and year ("4 baptisms, 1 marriage"), from records whose place
// reading is linked to the place of the lane's chip (record.placeId, or the current event.place assertion linked with
// { placeId }), confirmed or still proposed. A record also counts where a person in it lived (a linked `residence`
// of one of its personas; review answer a on PR #32). Records with no date are counted per chip (review answer b).
// A read-only view of the library (I7): nothing is stored.
import { linkedPlaceId } from "../evidence/domain/placeLink.js";
import { fromJdn } from "../evidence/domain/fuzzyDate.js";
import { regionResolver } from "../evidence/domain/regionVersions.js";

// the kinds in the order a mark names them (as RECORD_KINDS in the evidence layer), with their plurals
const KINDS = [["baptism", "baptisms"], ["birth", "births"], ["marriage", "marriages"], ["death", "deaths"], ["burial", "burials"],
  ["census", "census entries"], ["notice", "notices"], ["deed", "deeds"], ["adoption", "adoptions"], ["divorce", "divorces"], ["other", "other records"]];
const PRINCIPAL = ["child", "groom", "bride", "deceased", "subject", "head"];

/** "4 baptisms, 1 marriage" for a list of records with a `kind`. */
export function countLabel(records) {
  const n = new Map();
  for (const r of records) n.set(r.kind, (n.get(r.kind) ?? 0) + 1);
  return KINDS.filter(([k]) => n.has(k)).map(([k, plural]) => `${n.get(k)} ${n.get(k) === 1 ? (k === "other" ? "other record" : k === "census" ? "census entry" : k) : plural}`).join(", ");
}

/**
 * The records of each chip's place, by year: Local lane items.
 * @param snapshot  library.searchIndex.snapshot() (records, personas, assertions, decisions, regions, pages)
 * @param chips     [{ key, placeId, label }]: the lane's chips linked to a gazetteer place
 * @returns {{ items: object[], undated: { [chipKey]: number } }}
 *   item: { id, kind: "records", year, end: null, chip, source: "records", label, proposed, records: [{ recordId, kind,
 *           when, names, residents, confirmed, open: { copyId, pageId, regionId } | null }] }
 *   residents: the names of the people in the record who lived at the place, when it counts there by residence only
 */
export function recordMarksFor(snapshot, chips) {
  const items = [], undated = {}, lists = {};
  const want = new Map(chips.filter((c) => c.placeId).map((c) => [c.placeId, c]));
  if (!snapshot || !want.size) return { items, undated, lists };
  const decisionOf = new Map((snapshot.decisions ?? []).map((d) => [d.assertionId, d.status]));
  const superseded = new Set((snapshot.assertions ?? []).map((a) => a.supersedesId).filter(Boolean));
  // the current place reading of each record: { placeId, confirmed }
  const placeOf = new Map();
  const homes = [];   // current residence readings: { personaId, placeId, confirmed }
  for (const a of snapshot.assertions ?? []) {
    if (superseded.has(a.id)) continue;
    const isEvent = a.property === "event.place" && a.subjectType === "record";
    const isHome = a.property === "residence" && a.subjectType === "persona";
    if (!isEvent && !isHome) continue;
    const status = decisionOf.get(a.id) ?? a.status;
    if (status === "rejected") continue;
    if (isEvent) placeOf.set(a.subjectId, { placeId: linkedPlaceId(a), confirmed: status === "confirmed" });
    else if (linkedPlaceId(a)) homes.push({ personaId: a.subjectId, placeId: linkedPlaceId(a), confirmed: status === "confirmed" });
  }
  const personasOf = new Map(), personaById = new Map();
  for (const p of snapshot.personas ?? []) {
    personaById.set(p.id, p);
    if (!personasOf.has(p.recordId)) personasOf.set(p.recordId, []);
    personasOf.get(p.recordId).push(p);
  }
  // record → chip key → { confirmed, residents }: where people in the record lived
  const livedAt = new Map();
  for (const h of homes) {
    const p = personaById.get(h.personaId), chip = want.get(h.placeId);
    if (!p || !chip) continue;
    if (!livedAt.has(p.recordId)) livedAt.set(p.recordId, new Map());
    const m = livedAt.get(p.recordId);
    const cur = m.get(chip.key) ?? { confirmed: false, residents: [] };
    cur.confirmed ||= h.confirmed;
    if (!cur.residents.includes(p.nameAsWritten)) cur.residents.push(p.nameAsWritten);
    m.set(chip.key, cur);
  }
  const entryOf = entryMaker(snapshot, personasOf);
  const groups = new Map();   // `${chip}|${year}` → { chip, year, records }
  for (const rec of snapshot.records ?? []) {
    const reading = placeOf.get(rec.id);
    const placeId = reading?.placeId ?? rec.placeId ?? null;
    // the chips this record counts at: its event's place, then where people in it lived
    const at = new Map();
    const eventChip = placeId ? want.get(placeId) : null;
    // a record placed by its own placeId (no reading) counts as confirmed: it was set, not read
    if (eventChip) at.set(eventChip.key, { confirmed: reading ? reading.confirmed : true, residents: [] });
    for (const [key, home] of livedAt.get(rec.id) ?? []) if (!at.has(key)) at.set(key, home);
    if (!at.size) continue;
    const base = entryOf(rec);
    for (const [key, how] of at) {
      const e = { ...base, residents: how.residents, confirmed: how.confirmed };
      (lists[key] ??= []).push(e);   // the place's whole list (PR #37), undated ones too
      if (e.year == null) { undated[key] = (undated[key] ?? 0) + 1; continue; }
      const k = `${key}|${e.year}`;
      if (!groups.has(k)) groups.set(k, { chip: key, year: e.year, records: [] });
      groups.get(k).records.push(e);
    }
  }
  for (const g of groups.values()) {
    g.records.sort((a, b) => KINDS.findIndex(([k]) => k === a.kind) - KINDS.findIndex(([k]) => k === b.kind) || String(a.when).localeCompare(String(b.when)));
    items.push({ id: `rec:${g.chip}:${g.year}`, kind: "records", year: g.year, end: null, chip: g.chip, source: "records",
      label: countLabel(g.records), proposed: g.records.filter((r) => !r.confirmed).length, records: g.records });
  }
  for (const k of Object.keys(lists)) lists[k].sort(byDay);
  return { items: items.sort((a, b) => a.year - b.year || a.chip.localeCompare(b.chip)), undated, lists };
}

const byDay = (a, b) => (a.day == null) - (b.day == null) || (a.day ?? 0) - (b.day ?? 0) || String(a.when).localeCompare(String(b.when));

// one record as a list entry: kind, date, its principal names, the others as "name (role)", where to open it
function entryMaker(snapshot, personasOf) {
  const regions = new Map((snapshot.regions ?? []).map((r) => [r.id, r])), pages = new Map((snapshot.pages ?? []).map((p) => [p.id, p]));
  const latest = regionResolver(regions);   // a corrected box: its newest version
  return (rec) => {
    const d = rec.event?.earliestDay ?? rec.eventEarliestDay;
    const day = Number.isInteger(d) ? d : null, year = day == null ? null : fromJdn(day, "gregorian").year;
    const people = personasOf.get(rec.id) ?? [];
    const principal = people.filter((p) => PRINCIPAL.includes(p.role));
    const named = principal.length ? principal : people.slice(0, 1);
    const { region, history } = latest(rec.regionIds?.[0]), page = region ? pages.get(region.pageId) : null;
    return {
      recordId: rec.id, kind: rec.kind, when: rec.event?.asWritten || rec.event?.earliest || (year == null ? "no date" : String(year)), year, day,
      names: named.map((p) => p.nameAsWritten),
      // who is in it, for links to the people of the tree they are accepted for (PR #37 review, b)
      personas: people.filter((p) => p.nameAsWritten).map((p) => ({ id: p.id, name: p.nameAsWritten, role: p.role ?? "", principal: named.includes(p) })),
      others: [...new Set(people.filter((p) => !named.includes(p) && p.nameAsWritten).map((p) => `${p.nameAsWritten}${p.role ? ` (${p.role})` : ""}`))],
      residents: [], confirmed: true,
      open: page ? { copyId: page.copyId, pageId: page.id, regionId: region.id } : null, boxCorrected: history.length > 0,
    };
  };
}

/** List entries for any records (the ones read at a place but not linked to it yet): no place confirmation. */
export function recordEntriesFor(snapshot, recordIds) {
  if (!snapshot) return [];
  const personasOf = new Map();
  for (const p of snapshot.personas ?? []) { if (!personasOf.has(p.recordId)) personasOf.set(p.recordId, []); personasOf.get(p.recordId).push(p); }
  const records = new Map((snapshot.records ?? []).map((r) => [r.id, r]));
  const entryOf = entryMaker(snapshot, personasOf);
  return (recordIds ?? []).map((id) => records.get(id)).filter(Boolean).map((rec) => ({ ...entryOf(rec), confirmed: undefined })).sort(byDay);
}

/**
 * The list of a chip's place (PR #37): its keys merged (one place, one chip), each record once, by date, undated last;
 * the kinds with their counts, and the records read there but not linked yet.
 * @returns {{ list, kinds: [{ kind, label, n }], undated: number, unlinkedList }}
 */
export function placeRecordList(lists, keys, unlinked = {}) {
  const seen = new Set(), list = [], unl = new Set(), unlinkedList = [];
  for (const k of keys ?? []) for (const e of lists?.[k] ?? []) if (!seen.has(e.recordId)) { seen.add(e.recordId); list.push(e); }
  for (const k of keys ?? []) for (const e of unlinked?.[k] ?? []) if (!seen.has(e.recordId) && !unl.has(e.recordId)) { unl.add(e.recordId); unlinkedList.push(e); }
  list.sort(byDay); unlinkedList.sort(byDay);
  const kinds = KINDS.map(([kind, plural]) => ({ kind, n: list.filter((e) => e.kind === kind).length, plural }))
    .filter((k) => k.n).map(({ kind, n, plural }) => ({ kind, n, label: plural }));
  return { list, kinds, undated: list.filter((e) => e.year == null).length, unlinkedList };
}
