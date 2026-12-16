// Your records on the Local lane (reviewer's choices, 2026-12-16): a village Wikidata knows little about still has
// what you read in its registers. One mark per place and year ("4 baptisms, 1 marriage"), from records whose place
// reading is linked to the place of the lane's chip (record.placeId, or the current event.place assertion linked with
// { placeId }), confirmed or still proposed. A read-only view of the library (I7): nothing is stored.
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
 *           when, names, confirmed, open: { copyId, pageId, regionId } | null }] }
 */
export function recordMarksFor(snapshot, chips) {
  const items = [], undated = {};
  const want = new Map(chips.filter((c) => c.placeId).map((c) => [c.placeId, c]));
  if (!snapshot || !want.size) return { items, undated };
  const decisionOf = new Map((snapshot.decisions ?? []).map((d) => [d.assertionId, d.status]));
  const superseded = new Set((snapshot.assertions ?? []).map((a) => a.supersedesId).filter(Boolean));
  // the current place reading of each record: { placeId, confirmed }
  const placeOf = new Map();
  for (const a of snapshot.assertions ?? []) {
    if (a.property !== "event.place" || a.subjectType !== "record" || superseded.has(a.id)) continue;
    const status = decisionOf.get(a.id) ?? a.status;
    if (status === "rejected") continue;
    placeOf.set(a.subjectId, { placeId: linkedPlaceId(a), confirmed: status === "confirmed" });
  }
  const personasOf = new Map();
  for (const p of snapshot.personas ?? []) { if (!personasOf.has(p.recordId)) personasOf.set(p.recordId, []); personasOf.get(p.recordId).push(p); }
  const regions = new Map((snapshot.regions ?? []).map((r) => [r.id, r])), pages = new Map((snapshot.pages ?? []).map((p) => [p.id, p]));
  const groups = new Map();   // `${chip}|${year}` → { chip, year, records }
  for (const rec of snapshot.records ?? []) {
    const reading = placeOf.get(rec.id);
    const placeId = reading?.placeId ?? rec.placeId ?? null;
    const chip = placeId ? want.get(placeId) : null;
    if (!chip) continue;
    const day = rec.event?.earliestDay ?? rec.eventEarliestDay;
    if (!Number.isInteger(day)) { undated[chip.key] = (undated[chip.key] ?? 0) + 1; continue; }
    const year = fromJdn(day, "gregorian").year;
    const people = personasOf.get(rec.id) ?? [];
    const principal = people.filter((p) => PRINCIPAL.includes(p.role));
    const region = regions.get(rec.regionIds?.[0]), page = region ? pages.get(region.pageId) : null;
    const k = `${chip.key}|${year}`;
    if (!groups.has(k)) groups.set(k, { chip: chip.key, year, records: [] });
    groups.get(k).records.push({
      recordId: rec.id, kind: rec.kind, when: rec.event?.asWritten || rec.event?.earliest || String(year),
      names: (principal.length ? principal : people.slice(0, 1)).map((p) => p.nameAsWritten),
      // a record placed by its own placeId (no reading) counts as confirmed: it was set, not read
      confirmed: reading ? reading.confirmed : true,
      open: page ? { copyId: page.copyId, pageId: page.id, regionId: region.id } : null,
    });
  }
  for (const g of groups.values()) {
    g.records.sort((a, b) => KINDS.findIndex(([k]) => k === a.kind) - KINDS.findIndex(([k]) => k === b.kind) || String(a.when).localeCompare(String(b.when)));
    items.push({ id: `rec:${g.chip}:${g.year}`, kind: "records", year: g.year, end: null, chip: g.chip, source: "records",
      label: countLabel(g.records), proposed: g.records.filter((r) => !r.confirmed).length, records: g.records });
  }
  return { items: items.sort((a, b) => a.year - b.year || a.chip.localeCompare(b.chip)), undated };
}
