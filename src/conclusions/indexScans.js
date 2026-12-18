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

// Values from the scan (polish, 2026-12-18): once an index entry is linked to its scan, its proposed values that the
// record read from the scan also says can be confirmed in one step. The person of the scan's record is the one in the
// same role (the child of a birth, the deceased of a death; for a marriage the groom or bride whose name is closest),
// as Matches reads them together (src/resolve/profiles.js, borrowFromScans).
const SAME_ROLE = { child: ["child"], deceased: ["deceased"], subject: ["groom", "bride", "subject", "head"] };
const tokensOf = (s) => (fold(s ?? "").match(/[a-z]+/g) ?? []).filter((w) => w.length >= 2);
const LABEL = { name: "name", "event.date": "date", "event.place": "place" };

function sameName(a, b) {
  const x = tokensOf(a), y = tokensOf(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((t) => long.includes(t));
}
const narrow = (d) => Number.isInteger(d?.earliestDay) && Number.isInteger(d?.latestDay) && d.latestDay - d.earliestDay <= 31;
const sameDate = (a, b) => narrow(a) && narrow(b) && a.earliestDay <= b.latestDay && b.earliestDay <= a.latestDay;
const samePlace = (a, b) => { const x = tokensOf(a).filter((w) => w.length >= 4); return tokensOf(b).some((w) => w.length >= 4 && x.includes(w)); };

const dayText = (d) => [d?.year, d?.month, d?.day].filter((x) => x != null).map((x, i) => (i ? String(x).padStart(2, "0") : String(x))).join("-");
const live = (list, prop) => list.filter((a) => a.property === prop && a.status !== "rejected");
const valueOf = (list, prop) => { const l = live(list, prop); return l.find((a) => a.status === "confirmed") ?? l[l.length - 1] ?? null; };

/**
 * What the scan says about the index entry's proposed values (read-only): null when the entry is not linked to a scan;
 * else { scanRecordId, scanLabel, agree: [{ assertion, label, scanValue }], differ: [{ assertion, label, scanValue }] }.
 * A value the scan's record does not give is in neither list.
 */
export async function scanAgreement(library, indexRecordId) {
  const { scanOf } = await scanLinks(library);
  const scanId = scanOf.get(indexRecordId);
  if (!scanId) return null;
  const [index, scan] = await Promise.all([library.records.getRecord(indexRecordId), library.records.getRecord(scanId)]);
  if (!index || !scan) return null;
  const [indexPersonas, scanPersonas] = await Promise.all([library.records.personasOf(index.id), library.records.personasOf(scan.id)]);
  const person = indexPersonas[0];
  const own = [...await library.assertions.listCurrentBySubject(index.id), ...(person ? await library.assertions.listCurrentBySubject(person.id) : [])];
  const scanOwn = await library.assertions.listCurrentBySubject(scan.id);
  // the scan's person: same role, the closest name
  let other = null, best = -1;
  for (const p of scanPersonas.filter((x) => (SAME_ROLE[person?.role] ?? []).includes(x.role))) {
    const a = valueOf(await library.assertions.listCurrentBySubject(p.id), "name");
    const n = a?.originalValue || p.nameAsWritten;
    const shared = tokensOf(n).filter((t) => tokensOf(person.nameAsWritten).includes(t)).length;
    if (shared > best) { best = shared; other = { persona: p, name: n, from: a }; }
  }
  const dateA = valueOf(scanOwn, "event.date"), placeA = valueOf(scanOwn, "event.place");
  const scanDate = dateA?.normalizedValue ?? scan.event ?? null;
  const scanPlace = placeA?.originalValue ?? "";
  const out = { scanRecordId: scan.id, scanLabel: recordLabel(scan, scanPersonas), agree: [], differ: [] };
  for (const a of own.filter((x) => x.status === "proposed" && LABEL[x.property])) {
    let scanValue = null, same = false, from = null, normalized;
    if (a.property === "name" && other) { scanValue = other.name; same = sameName(a.originalValue, other.name); from = other.from; }
    if (a.property === "event.date" && scanDate) { scanValue = scanDate.asWritten || dayText(scanDate); same = sameDate(a.normalizedValue, scanDate); from = dateA; normalized = scanDate; }
    if (a.property === "event.place" && scanPlace) { scanValue = scanPlace; same = samePlace(a.originalValue, scanPlace); from = placeA; }
    if (scanValue == null) continue;
    // scanFrom: the scan's own assertion of the value (its citation, for a correction from the scan)
    (same ? out.agree : out.differ).push({ assertion: a, label: LABEL[a.property], scanValue, scanFrom: from ?? null, ...(normalized ? { scanNormalized: normalized } : {}) });
  }
  return out;
}

/**
 * USER ACTION: confirm the index entry's values the scan agrees with (those of `assertionIds` that still agree and are
 * still proposed). Returns the number confirmed.
 */
export async function confirmFromScan({ library, indexRecordId, assertionIds, decidedBy = "user" }) {
  const now = await scanAgreement(library, indexRecordId);
  if (!now) throw new Error("that index entry is not linked to a scan");
  const ids = new Set(assertionIds);
  let n = 0;
  for (const { assertion } of now.agree) {
    if (!ids.has(assertion.id)) continue;
    await library.assertions.confirmAssertion(assertion.id, { decidedBy });
    n += 1;
  }
  return n;
}

/**
 * USER ACTION (PR #46 review, b): take the scan's value for an index entry's value that differs from it. The index
 * entry gets a confirmed correction that supersedes the index's value (kept, superseded), citing the scan's own
 * value where the scan's record has one. Checks again that the value still differs.
 */
export async function correctFromScan({ library, indexRecordId, assertionId, decidedBy = "user" }) {
  const now = await scanAgreement(library, indexRecordId);
  if (!now) throw new Error("that index entry is not linked to a scan");
  const d = now.differ.find((x) => x.assertion.id === assertionId);
  if (!d) throw new Error("that value no longer differs from the scan");
  const old = d.assertion;
  const run = await library.runs.startRun({ processor: "manual", processorVersion: "index-scan-1", parameters: { action: "correct-from-scan", assertionId, scanRecordId: now.scanRecordId } });
  try {
    const a = await library.assertions.enterAsUser({
      subjectType: old.subjectType, subjectId: old.subjectId, property: old.property, originalValue: d.scanValue,
      ...(d.scanNormalized ? { normalizedValue: d.scanNormalized } : d.scanFrom?.normalizedValue !== undefined ? { normalizedValue: d.scanFrom.normalizedValue } : {}),
      runId: run.id, citation: d.scanFrom?.citation ?? old.citation, supersedesId: old.id,
    }, { decidedBy });
    await library.runs.finishRun(run.id, "succeeded");
    return a;
  } catch (e) {
    await library.runs.finishRun(run.id, "failed").catch(() => {});
    throw e;
  }
}
