import { recordLabel } from "./notes.js";

// An Archives index entry and its scan (Archives indexes, part B; reviewer's choice 2026-12-17): when you add the scan
// of a register page an index record cites, the index record can be linked to the record you read on that page. The
// link is one user assertion, confirmed and citing the index record's region:
//   - on the index record: indexEntryOf, normalizedValue { recordId }   (null when unlinked)
// A change or an unlink supersedes it (I1). Meridian only suggests the page and the record; you link.

export const SCAN_PROPERTY = "indexEntryOf";

const linkedRecord = (a) => (a?.normalizedValue && typeof a.normalizedValue === "object" ? a.normalizedValue.recordId ?? null : null);

/** Every current scan link: { scanOf: Map indexRecordId → recordId, indexOf: Map recordId → [indexRecordId] }. */
export async function scanLinks(library) {
  const all = (await library.assertions.listByStatus("confirmed")).filter((a) => a.property === SCAN_PROPERTY);
  const superseded = new Set(all.map((a) => a.supersedesId).filter(Boolean));
  const scanOf = new Map(), indexOf = new Map();
  for (const a of all) {
    if (superseded.has(a.id) || !linkedRecord(a)) continue;
    const r = linkedRecord(a);
    scanOf.set(a.subjectId, r);
    indexOf.set(r, [...(indexOf.get(r) ?? []), a.subjectId]);
  }
  return { scanOf, indexOf };
}

const current = async (library, recordId) =>
  (await library.assertions.listCurrentBySubject(recordId)).find((a) => a.property === SCAN_PROPERTY) ?? null;

async function withRun(library, parameters, fn) {
  const run = await library.runs.startRun({ processor: "manual", processorVersion: "index-scan-1", parameters });
  try { const out = await fn(run); await library.runs.finishRun(run.id, "succeeded"); return out; }
  catch (e) { await library.runs.finishRun(run.id, "failed").catch(() => {}); throw e; }
}

/** USER ACTION: this index entry is that record, read from its scan. Writes (or supersedes) the index record's `indexEntryOf`. */
export async function linkIndexEntry({ library, indexRecordId, recordId, decidedBy = "user" }) {
  const index = await library.records.getRecord(indexRecordId), record = await library.records.getRecord(recordId);
  if (!index) throw new Error(`No record ${indexRecordId}`);
  if (!record) throw new Error(`No record ${recordId}`);
  if (index.id === record.id) throw new Error("An index entry cannot be its own scan");
  const old = await current(library, index.id);
  if (old && linkedRecord(old) === record.id) return old;
  return withRun(library, { action: "link-index-entry", indexRecordId, recordId }, async (run) =>
    library.assertions.enterAsUser({ subjectType: "record", subjectId: index.id, property: SCAN_PROPERTY, originalValue: recordLabel(record, await library.records.personasOf(record.id)),
      normalizedValue: { recordId: record.id }, runId: run.id, citation: { regionId: index.regionIds[0] ?? null }, supersedesId: old?.id ?? null }, { decidedBy }));
}

/** USER ACTION: the index entry is not that record after all (the link is superseded, history kept). */
export async function unlinkIndexEntry({ library, indexRecordId, decidedBy = "user" }) {
  const index = await library.records.getRecord(indexRecordId);
  if (!index) throw new Error(`No record ${indexRecordId}`);
  const old = await current(library, index.id);
  if (!old || !linkedRecord(old)) return null;
  return withRun(library, { action: "unlink-index-entry", indexRecordId }, async (run) =>
    library.assertions.enterAsUser({ subjectType: "record", subjectId: index.id, property: SCAN_PROPERTY, originalValue: "",
      normalizedValue: { recordId: null }, runId: run.id, citation: { regionId: index.regionIds[0] ?? null }, supersedesId: old.id }, { decidedBy }));
}
