import { invalid, notFound } from "../domain/errors.js";
import { fuzzyDate } from "../domain/fuzzyDate.js";
import { defaultCalendar } from "./contract.js";
import { recordsOfPage } from "./pageRecords.js";
import { snapshotReader } from "../snapshotReader.js";

// Reviewing proposals (P6.T4). Confirming and rejecting are the assertion store's own user actions
// (confirmAssertion / rejectAssertion). A correction is a NEW assertion entered by the researcher that supersedes
// the proposal (same subject, property and citation); the proposal stays, superseded, for the record.

const DATE_PROPERTIES = new Set(["birth.date", "death.date", "event.date"]);

/**
 * Normalised value of a corrected date or age typed in the review form.
 *   date: { year, month?, day?, calendar? }  ->  FuzzyDate (calendar defaults like the contract: Julian before 1919)
 *   age:  { value, unit? }                    ->  { value, unit }
 */
export function normalizedCorrection(property, { asWritten = "", year, month, day, calendar, value, unit } = {}) {
  const int = (v) => (v === "" || v == null ? null : Number(v));
  if (DATE_PROPERTIES.has(property)) {
    const y = int(year);
    if (!Number.isInteger(y)) throw invalid("a corrected date needs at least the year");
    return fuzzyDate({ asWritten, year: y, month: int(month), day: int(day), calendar: calendar || defaultCalendar(y, int(month), int(day)) });
  }
  if (property === "age") {
    const n = int(value);
    if (!Number.isInteger(n) || n < 0) throw invalid("a corrected age needs a whole number");
    return { value: n, unit: unit || "years" };
  }
  return undefined;
}

/**
 * USER ACTION: correct a proposed (or confirmed) value. Writes a `manual` run and a confirmed assertion that
 * supersedes the old one. `fields` = { originalValue, ...date or age parts }.
 */
export async function correctAssertion({ library, assertionId, fields, decidedBy = "user" }) {
  const old = await library.assertions.get(assertionId);
  if (!old) throw notFound("Assertion", assertionId);
  if (old.objectPersonaId) throw invalid("a relation cannot be corrected here; reject it instead");
  const originalValue = String(fields?.originalValue ?? "").trim();
  if (!originalValue) throw invalid("enter the corrected value as written");
  const normalizedValue = normalizedCorrection(old.property, { ...fields, asWritten: originalValue });
  const run = await library.runs.startRun({ processor: "manual", processorVersion: "review-1", parameters: { action: "correct", assertionId } });
  try {
    const a = await library.assertions.enterAsUser({
      subjectType: old.subjectType, subjectId: old.subjectId, property: old.property, originalValue,
      ...(normalizedValue !== undefined ? { normalizedValue } : {}),
      runId: run.id, citation: old.citation, supersedesId: old.id,
    }, { decidedBy });
    await library.runs.finishRun(run.id, "succeeded");
    return a;
  } catch (e) {
    await library.runs.finishRun(run.id, "failed").catch(() => {});
    throw e;
  }
}

/** Pages of a copy with proposals waiting: [{ page, proposed }], in page order. */
export async function proposalsByPage(library, copyId, recordsOfPage) {
  const out = [];
  for (const page of await library.pages.listPages(copyId)) {
    const items = await recordsOfPage(library, page.id);
    const proposed = items.reduce((n, i) => n + i.counts.proposed, 0);
    if (proposed) out.push({ page, proposed });
  }
  return out;
}

// Records to review (2026-12-17): every record, across documents and pages, with values still proposed.
const PRINCIPAL = ["child", "groom", "bride", "deceased", "subject", "head"];
/** Who proposed the values, in words. */
export const PROPOSER_LABELS = { "llm-extraction": "AI", tesseract: "OCR", transkribus: "Transkribus", "pdf-text": "PDF text", "llm-reading": "AI reading" };
export const proposerLabel = (agent) => PROPOSER_LABELS[agent] ?? agent;

/**
 * [{ id, record, copy, page, regionId, box, proposed, kind, date, place, person, proposers, createdAt, item }] for every
 * record with proposed values, in document and page order. `box` is the newest version of the record's box; `item` is
 * the `recordsOfPage` item (for Confirm all). Read-only.
 */
export async function recordsToReview(library) {
  // read once (large-library performance, 2026-12-19): the same lists from one snapshot, not a read per record
  const view = library.searchIndex ? snapshotReader(await library.searchIndex.snapshot({ includeWithdrawn: true })) : library;
  const out = [];
  for (const copy of await view.copies.listCurrent()) {
    for (const page of await view.pages.listPages(copy.id)) {
      for (const item of await recordsOfPage(view, page.id)) {
        if (!item.counts.proposed) continue;
        const all = [...item.recordAssertions, ...item.personas.flatMap((p) => p.assertions)];
        const found = (property) => item.recordAssertions.find((a) => a.property === property && a.status !== "rejected");
        const value = (property) => found(property)?.originalValue ?? "";
        // the date as read (1866-03-26, or the year for a range), else as written; `dateAsWritten` keeps the wording
        const n = found("event.date")?.normalizedValue;
        const date = n?.earliest ? (n.earliest === n.latest ? n.earliest : n.earliest.slice(0, 4)) : value("event.date");
        const main = item.personas.find((p) => PRINCIPAL.includes(p.persona.role)) ?? item.personas[0];
        out.push({
          id: item.record.id, record: item.record, copy, page, regionId: item.regionId, box: item.region?.kind === "page" ? null : item.region?.box ?? null,
          proposed: item.counts.proposed, kind: item.record.kind, date, dateAsWritten: value("event.date"), place: value("event.place"),
          person: main?.persona.nameAsWritten ?? "", proposers: [...new Set(all.filter((a) => a.status === "proposed").map((a) => a.agent))],
          createdAt: item.record.createdAt, item,
        });
      }
    }
  }
  return out;
}

/**
 * The list as shown: filtered by document (copy id), kind and proposer; oldest or newest first (by when the record was
 * read); records skipped for now at the end, in the order they were skipped. Pure.
 */
export function orderForReview(list, { sort = "oldest", documentId = "", kind = "", proposer = "", skipped = [] } = {}) {
  const kept = list.filter((r) => (!documentId || r.copy.id === documentId) && (!kind || r.kind === kind) && (!proposer || r.proposers.includes(proposer)));
  const by = (a, b) => (a.createdAt === b.createdAt ? 0 : (a.createdAt < b.createdAt) === (sort !== "newest") ? -1 : 1);
  const skip = new Map(skipped.map((id, i) => [id, i]));
  const now = kept.filter((r) => !skip.has(r.id)).sort(by);
  const later = kept.filter((r) => skip.has(r.id)).sort((a, b) => skip.get(a.id) - skip.get(b.id));
  return [...now, ...later];
}
