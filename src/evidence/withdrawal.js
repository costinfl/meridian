import { NOTE_PROPERTIES } from "./notes.js";

// Withdraw a record (reviewer's choices, 2026-12-17). A record read by mistake or read twice is not deleted: one
// confirmed user assertion on it, `withdrawn` with normalizedValue { withdrawn: true, reason, ended }, citing its first box,
// takes it out of every list; Restore supersedes it with { withdrawn: false } (I1). The project's half (links,
// attached evidence) is in conclusions/recordWithdrawal.js. `ended` (PR #43 review, a) remembers what withdrawing
// ended (links, attachments, note links), so Restore can offer them back; `reason` (b) is optional.

/** The reasons offered when withdrawing (any typed text is kept as written). */
export const WITHDRAWAL_REASONS = ["read twice", "wrong box", "misread"];

export const WITHDRAWAL_PROPERTY = "withdrawn";
/** Properties that are marks, not values read from the record: never shown or counted as values. */
export const HIDDEN_PROPERTIES = [...NOTE_PROPERTIES, WITHDRAWAL_PROPERTY, "indexEntryOf"];

/**
 * The records whose current withdrawal mark says withdrawn: Map recordId → the mark (an assertion). Pure; `assertions`
 * as stored (confirmed marks only count; a superseded mark does not).
 */
export function withdrawalMarks(assertions) {
  const marks = assertions.filter((a) => a.property === WITHDRAWAL_PROPERTY && a.subjectType === "record" && a.status === "confirmed");
  const superseded = new Set(marks.map((a) => a.supersedesId).filter(Boolean));
  const out = new Map();
  for (const a of marks) if (!superseded.has(a.id) && a.normalizedValue?.withdrawn) out.set(a.subjectId, a);
  return out;
}
export const withdrawnRecordIds = (assertions) => new Set(withdrawalMarks(assertions).keys());

/** The current mark of one record (withdrawn or restored), or null. */
async function currentMark(library, recordId) {
  return (await library.assertions.listCurrentBySubject(recordId)).find((a) => a.property === WITHDRAWAL_PROPERTY) ?? null;
}
export async function isWithdrawn(library, recordId) {
  return !!(await currentMark(library, recordId))?.normalizedValue?.withdrawn;
}

async function mark(library, recordId, withdrawn, reason, decidedBy, ended = null) {
  const record = await library.records.getRecord(recordId);
  if (!record) throw new Error(`No record ${recordId}`);
  const old = await currentMark(library, recordId);
  if (!!old?.normalizedValue?.withdrawn === withdrawn) throw new Error(withdrawn ? "that record is withdrawn already" : "that record is not withdrawn");
  const run = await library.runs.startRun({ processor: "manual", processorVersion: "withdraw-record-1", parameters: { action: withdrawn ? "withdraw-record" : "restore-record", recordId } });
  try {
    const a = await library.assertions.enterAsUser({
      subjectType: "record", subjectId: recordId, property: WITHDRAWAL_PROPERTY, originalValue: withdrawn ? "withdrawn" : "restored",
      normalizedValue: withdrawn ? { withdrawn: true, reason: String(reason ?? "").trim(), ended: ended ?? { links: [], facts: [], notes: [] } } : { withdrawn: false }, runId: run.id,
      citation: { regionId: record.regionIds[0] ?? null }, supersedesId: old?.id ?? null,
    }, { decidedBy });
    await library.runs.finishRun(run.id, "succeeded");
    return a;
  } catch (e) {
    await library.runs.finishRun(run.id, "failed").catch(() => {});
    throw e;
  }
}
/** USER ACTION (the evidence half of withdrawRecord): mark the record withdrawn. */
export const markWithdrawn = ({ library, recordId, reason = "", ended = null, decidedBy = "user" }) => mark(library, recordId, true, reason, decidedBy, ended);
/** The current withdrawal mark of a withdrawn record (its reason and what it ended), or null. */
export async function withdrawalOf(library, recordId) {
  const m = await currentMark(library, recordId);
  return m?.normalizedValue?.withdrawn ? m : null;
}
/** USER ACTION: Restore, the record is shown again (its links and attachments do not come back by themselves). */
export const markRestored = ({ library, recordId, decidedBy = "user" }) => mark(library, recordId, false, "", decidedBy);

/**
 * A snapshot without withdrawn records: their personas and the assertions about them (and their decisions) are left
 * out; the withdrawal marks themselves stay, so the search indexer sees the change. Pure.
 */
export function withoutWithdrawn(snapshot) {
  const out = withdrawnRecordIds(snapshot.assertions ?? []);
  if (!out.size) return snapshot;
  const personas = new Set((snapshot.personas ?? []).filter((p) => out.has(p.recordId)).map((p) => p.id));
  const gone = (a) => a.property !== WITHDRAWAL_PROPERTY && (out.has(a.subjectId) || personas.has(a.subjectId) || (a.objectPersonaId && personas.has(a.objectPersonaId)));
  const assertions = snapshot.assertions.filter((a) => !gone(a));
  const kept = new Set(assertions.map((a) => a.id));
  return {
    ...snapshot,
    records: snapshot.records.filter((r) => !out.has(r.id)),
    personas: snapshot.personas.filter((p) => !personas.has(p.id)),
    assertions,
    decisions: (snapshot.decisions ?? []).filter((d) => kept.has(d.assertionId)),
  };
}
