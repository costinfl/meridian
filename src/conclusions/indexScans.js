// Archives index entries and their scans (Archives indexes, part B; reviewer's choice 2026-12-17). When you add the
// scan of a register page that a saved index record cites, the page suggests linking the two. A page fits an entry
// when its file is the image the index cites (the file name ends with the image's name), or when it is of the same
// register (the same source, or the register's call number in the file name) at the image's number (the number at
// the end of the file name; for a file of several pages, the page number). Read-only here; the link itself is the
// user action linkIndexEntry (src/evidence/indexScans.js).

import { recordsOfPage, scanLinks, recordLabel } from "../evidence/index.js";
import { fold } from "../archives/idxIndex.js";
import { isIndexCopy, savedRecordOf } from "./indexRecords.js";

const stem = (name) => String(name ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
const squash = (s) => fold(s ?? "").replace(/[^a-z0-9]+/g, "");
/** The number at the end of a file name or image ("…_0107.TIFF" → 107), or null. */
export const trailingNumber = (s) => { const m = /(\d+)\D*$/.exec(stem(s)); return m ? Number(m[1]) : null; };
const KIND_GROUP = { birth: "b", baptism: "b", death: "d", burial: "d", marriage: "m" };
export const kindGroup = (kind) => KIND_GROUP[kind] ?? "o";

/** What the entry key of an older save holds: "registerId|name|date|act|image". */
function fromKey(key) {
  const parts = String(key ?? "").split("|");
  return parts.length >= 5 ? { act: parts[parts.length - 2], image: parts[parts.length - 1] } : { act: "", image: "" };
}

/**
 * The saved index records (not withdrawn), with what their scan is known by:
 * [{ recordId, regionId, copyId, sourceId, call, registerId, act, image, imageNo, kind, name, label }]
 */
export async function indexEntryRecords(library) {
  const out = [];
  for (const copy of (await library.copies.listCurrent()).filter(isIndexCopy)) {
    const s = await savedRecordOf(library, copy);
    if (!s?.record) continue;
    const run = await library.runs.getRun(s.record.runId).catch(() => null);
    const p = run?.parameters ?? {};
    const { act, image } = p.image != null ? { act: p.act ?? "", image: p.image } : fromKey(p.entry);
    const source = copy.sourceId ? await library.sources.get(copy.sourceId) : null;
    const personas = s.item?.personas?.map((x) => x.persona) ?? [];
    out.push({
      recordId: s.record.id, regionId: s.regionId, copyId: copy.id, sourceId: copy.sourceId ?? null, call: source?.callNumber?.file ?? "",
      registerId: p.registerId ?? null, act, image, imageNo: trailingNumber(image), kind: s.record.kind, name: personas[0]?.nameAsWritten ?? "",
      label: recordLabel(s.record, personas),
    });
  }
  return out;
}

/** Why this page is the scan of that index entry ("the file is the image the index cites", …), or null. */
export function pageFits(entry, copy, page) {
  if (!copy || isIndexCopy(copy) || !entry.image) return null;
  const file = squash(stem(copy.fileName)), image = squash(stem(entry.image));
  if (image.length >= 6 && file.endsWith(image)) return "the file is the image the index cites";
  const prefix = squash(stem(entry.image).replace(/[_\s-]*\d+\D*$/, ""));
  const call = squash(entry.call);
  const sameRegister = (entry.sourceId && copy.sourceId === entry.sourceId) || (call.length >= 6 && file.includes(call)) || (prefix.length >= 6 && file.includes(prefix));
  if (!sameRegister || entry.imageNo == null) return null;
  const pageNo = (copy.pageCount ?? 1) > 1 ? page.pageIndex + 1 : trailingNumber(copy.fileName);
  return pageNo === entry.imageNo ? `same register, image ${entry.imageNo}` : null;
}

const nameWords = (s) => new Set((fold(s).match(/[a-z]+/g) ?? []).filter((w) => w.length >= 3));
/** The page's records an entry may be: same kind and a shared name word first, then same kind, then the rest. */
export function scanCandidates(entry, items) {
  const want = nameWords(entry.name), group = kindGroup(entry.kind);
  const scored = items.map((item) => {
    const sameKind = kindGroup(item.record.kind) === group;
    const named = item.personas.some((p) => [...nameWords(p.persona.nameAsWritten)].some((w) => want.has(w)));
    return { item, why: sameKind && named ? "same kind and name" : sameKind ? "same kind" : named ? "same name" : "on this page", rank: (sameKind ? 0 : 2) + (named ? 0 : 1) };
  });
  return scored.sort((a, b) => a.rank - b.rank).map(({ item, why }) => ({ item, why }));
}

/**
 * For a page: { suggestions: [{ entry, why, candidates: [{ item, why }] }] (index entries this page fits, not linked
 * yet), linked: Map recordId → [entry] (the page's records already linked to an index entry) }.
 */
export async function pageIndexScans(library, page, items = null) {
  const copy = page ? await library.copies.get(page.copyId) : null;
  if (!copy || isIndexCopy(copy)) return { suggestions: [], linked: new Map() };
  const its = items ?? await recordsOfPage(library, page.id);
  const [entries, links] = await Promise.all([indexEntryRecords(library), scanLinks(library)]);
  const byId = new Map(entries.map((e) => [e.recordId, e]));
  const linked = new Map();
  for (const item of its) {
    const list = (links.indexOf.get(item.record.id) ?? []).map((id) => byId.get(id)).filter(Boolean);
    if (list.length) linked.set(item.record.id, list);
  }
  const suggestions = [];
  for (const entry of entries) {
    if (links.scanOf.has(entry.recordId)) continue;
    const why = pageFits(entry, copy, page);
    if (why) suggestions.push({ entry, why, candidates: scanCandidates(entry, its) });
  }
  return { suggestions, linked };
}

/** An index record's scan, if linked: { recordId, label, copyId, pageId, regionId } or null. */
export async function scanOfIndexRecord(library, indexRecordId) {
  const { scanOf } = await scanLinks(library);
  const recordId = scanOf.get(indexRecordId);
  if (!recordId) return null;
  const record = await library.records.getRecord(recordId);
  if (!record) return null;
  const region = await library.pages.getRegion(record.regionIds[0]);
  const page = region ? await library.pages.getPage(region.pageId) : null;
  return { recordId, label: recordLabel(record, await library.records.personasOf(recordId)), copyId: page?.copyId ?? null, pageId: page?.id ?? null, regionId: region?.id ?? null };
}
