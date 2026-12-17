// Read-only view of what has been recorded on one page: its current regions and, per record, the personas and
// every assertion (with its effective status). Used by the Records tab and the review queue.
import { HIDDEN_PROPERTIES, WITHDRAWAL_PROPERTY } from "../withdrawal.js";
import { regionResolver } from "../domain/regionVersions.js";
import { searchKey } from "../domain/normalize.js";

/** Regions of a page that are not superseded (the whole-page region first). */
export async function currentRegionsOf(library, pageId) {
  const all = await library.pages.listRegions(pageId);
  const superseded = new Set(all.map((r) => r.supersedesId).filter(Boolean));
  return all.filter((r) => !superseded.has(r.id) && !r.withdrawn).sort((a, b) => (a.kind === "page" ? -1 : b.kind === "page" ? 1 : (a.createdAt < b.createdAt ? -1 : 1)));
}

/**
 * [{ record, regionId, region (the newest version of its box), readRegionId, readRegion (the box it was read from), history (earlier versions, oldest first), recordAssertions, personas: [{ persona, assertions }], counts: { proposed, confirmed, rejected } }]
 * for every record citing any region of the page (superseded regions included, so nothing read from an old box
 * disappears). Newest records first. Assertions superseded by a correction are left out; the correction is shown.
 */
export async function recordsOfPage(library, pageId, { withdrawn = false } = {}) {
  const regions = await library.pages.listRegions(pageId);
  const byId = new Map(regions.map((r) => [r.id, r]));
  const resolve = regionResolver(byId);   // a corrected box: the newest version, and the earlier ones
  const seen = new Set();
  const out = [];
  for (const region of regions) {
    for (const record of await library.records.recordsByRegion(region.id)) {
      if (seen.has(record.id)) continue;
      seen.add(record.id);
      const current = async (subjectId) => library.assertions.listCurrentBySubject(subjectId);
      const recordAssertions = await current(record.id);
      // a withdrawn record is left out (withdraw a record, 2026-12-17); `withdrawn: true` lists only those
      const withdrawal = recordAssertions.find((a) => a.property === WITHDRAWAL_PROPERTY && a.normalizedValue?.withdrawn) ?? null;
      if (!!withdrawal !== withdrawn) continue;
      const personas = [];
      for (const persona of await library.records.personasOf(record.id)) personas.push({ persona, assertions: await current(persona.id) });
      const all = [...recordAssertions, ...personas.flatMap((p) => p.assertions)];
      const counts = { proposed: 0, confirmed: 0, rejected: 0 };
      for (const a of all) if (!HIDDEN_PROPERTIES.includes(a.property)) counts[a.status]++;   // note links show in their own strip
      const regionId = record.regionIds[0];
      // the box shown, selected and cropped is the newest version; the one the record was read from is kept
      const { region: newest, history } = resolve(regionId);
      out.push({ record, withdrawal, regionId: newest?.id ?? regionId, region: newest, readRegionId: regionId, readRegion: byId.get(regionId) ?? null, history, recordAssertions, personas, counts });
    }
  }
  return out.sort((a, b) => (a.record.createdAt < b.record.createdAt ? 1 : -1));
}

/** The withdrawn records of a page (as recordsOfPage items, with `withdrawal`: the mark), newest first. */
export const withdrawnOfPage = (library, pageId) => recordsOfPage(library, pageId, { withdrawn: true });

const MAIN_ROLES = ["child", "groom", "bride", "deceased", "subject", "head"];
/**
 * Records on a page that look read twice (withdraw a record, 2026-12-17): the same kind, the same event date range
 * and the same main person (name folded). Map recordId → { otherId, newer }: `newer` for every one but the first read
 * of a group, whose `otherId` is the first; the first's `otherId` is the next. Pure; `items` as from recordsOfPage.
 */
export function duplicatesOnPage(items) {
  const groups = new Map();
  for (const it of items) {
    const main = it.personas.find((p) => MAIN_ROLES.includes(p.persona.role)) ?? it.personas[0];
    if (!main) continue;
    const r = it.record;
    const key = [r.kind, r.eventEarliestDay ?? "", r.eventLatestDay ?? "", searchKey(main.persona.nameAsWritten)].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  const out = new Map();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => (a.record.createdAt < b.record.createdAt ? -1 : a.record.createdAt > b.record.createdAt ? 1 : 0));
    g.forEach((it, i) => out.set(it.record.id, { otherId: i === 0 ? g[1].record.id : g[0].record.id, newer: i > 0 }));
  }
  return out;
}
