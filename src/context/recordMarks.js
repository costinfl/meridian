// Your records on the Local lane (reviewer's choices, 2026-12-16): a village Wikidata knows little about still has
// what you read in its registers. One mark per place and year ("4 baptisms, 1 marriage"), from records whose place
// reading is linked to the place of the lane's chip (record.placeId, or the current event.place assertion linked with
// { placeId }), confirmed or still proposed. A record also counts where a person in it lived (a linked `residence`
// of one of its personas; review answer a on PR #32). Records with no date are counted per chip (review answer b).
// A read-only view of the library (I7): nothing is stored.
import { linkedPlaceId } from "../evidence/domain/placeLink.js";
import { fromJdn } from "../evidence/domain/fuzzyDate.js";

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
  const items = [], undated = {};
  const want = new Map(chips.filter((c) => c.placeId).map((c) => [c.placeId, c]));
  if (!snapshot || !want.size) return { items, undated };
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
  const regions = new Map((snapshot.regions ?? []).map((r) => [r.id, r])), pages = new Map((snapshot.pages ?? []).map((p) => [p.id, p]));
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
    const day = rec.event?.earliestDay ?? rec.eventEarliestDay;
    if (!Number.isInteger(day)) { for (const key of at.keys()) undated[key] = (undated[key] ?? 0) + 1; continue; }
    const year = fromJdn(day, "gregorian").year;
    const people = personasOf.get(rec.id) ?? [];
    const principal = people.filter((p) => PRINCIPAL.includes(p.role));
    const region = regions.get(rec.regionIds?.[0]), page = region ? pages.get(region.pageId) : null;
    for (const [key, how] of at) {
      const k = `${key}|${year}`;
      if (!groups.has(k)) groups.set(k, { chip: key, year, records: [] });
      groups.get(k).records.push({
        recordId: rec.id, kind: rec.kind, when: rec.event?.asWritten || rec.event?.earliest || String(year),
        names: (principal.length ? principal : people.slice(0, 1)).map((p) => p.nameAsWritten),
        residents: how.residents, confirmed: how.confirmed,
        open: page ? { copyId: page.copyId, pageId: page.id, regionId: region.id } : null,
      });
    }
  }
  for (const g of groups.values()) {
    g.records.sort((a, b) => KINDS.findIndex(([k]) => k === a.kind) - KINDS.findIndex(([k]) => k === b.kind) || String(a.when).localeCompare(String(b.when)));
    items.push({ id: `rec:${g.chip}:${g.year}`, kind: "records", year: g.year, end: null, chip: g.chip, source: "records",
      label: countLabel(g.records), proposed: g.records.filter((r) => !r.confirmed).length, records: g.records });
  }
  return { items: items.sort((a, b) => a.year - b.year || a.chip.localeCompare(b.chip)), undated };
}
