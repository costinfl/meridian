import { searchKey } from "./domain/normalize.js";
import { snapshotReader } from "./snapshotReader.js";

// Stamps and margin notes (reviewer decisions, 2026-12-15). A box drawn around a stamp or margin note is read as
// its own record (often a later marriage, death, adoption or divorce of the person of the main entry). Linking it
// to its entry is two user assertions, both confirmed and citing the note's region:
//   - on the note's record:          noteOn,        normalizedValue { recordId }   (null when unlinked)
//   - on the note's subject persona: noteSubjectOf, normalizedValue { personaId }  (a persona of that entry; null when unlinked)
// A change or an unlink supersedes them (I1). Meridian only suggests the entry and the person; you confirm.

/** Label prefix of a region drawn around a stamp or margin note (PageRecords / TextReview, AI extraction). */
export const ANNOTATION_LABEL = "Margin note / stamp";
export const isAnnotationRegion = (r) => !!r && typeof r.label === "string" && r.label.startsWith(ANNOTATION_LABEL);
export const NOTE_PROPERTIES = ["noteOn", "noteSubjectOf"];

// roles of the record store: the people who take part as officials or helpers are never what a note is about
const OFFICIAL = new Set(["priest", "witness", "informant", "godparent"]);
const SUBJECT_ROLE_RANK = { subject: 0, child: 0, deceased: 1, groom: 2, bride: 2, spouse: 3, head: 3, member: 4 };

/** A short readable label of a record: "baptism 1850 · Ion Popa". */
export function recordLabel(record, personas = []) {
  const year = record?.event?.earliest ? String(record.event.earliest).slice(0, 4) : "";
  const main = [...personas].sort((a, b) => (SUBJECT_ROLE_RANK[a.role] ?? 9) - (SUBJECT_ROLE_RANK[b.role] ?? 9))[0];
  return [record?.kind ?? "record", year, main?.nameAsWritten].filter(Boolean).join(" · ");
}

function gapBetween(a, b) {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(dx, dy);
}

/**
 * Entries on the page a note may belong to, best first: [{ item, why }]. `items` as from recordsOfPage.
 * An entry whose box is around the note (or overlaps it) comes first, then the nearest one (an entry beside the
 * note, in the same band, before one above or below it); a whole-page record last.
 */
export function suggestEntries(noteItem, items) {
  const nb = noteItem?.region?.box;
  const scored = [];
  for (const item of items) {
    if (item.record.id === noteItem.record.id || isAnnotationRegion(item.region)) continue;
    const b = item.region?.box;
    if (!nb || !b || item.region.kind === "page") { scored.push({ item, why: "on this page", score: 1e6 }); continue; }
    const around = b.x0 <= nb.x0 && b.y0 <= nb.y0 && b.x1 >= nb.x1 && b.y1 >= nb.y1;
    const gap = gapBetween(nb, b);
    const band = Math.min(nb.y1, b.y1) - Math.max(nb.y0, b.y0) > 0;
    if (around) scored.push({ item, why: "around this note", score: -2 });
    else if (gap === 0) scored.push({ item, why: "overlaps this note", score: -1 });
    else scored.push({ item, why: band ? "beside this note" : "nearest to this note", score: band ? gap * 0.5 : gap });
  }
  return scored.sort((a, b) => a.score - b.score).map(({ item, why }) => ({ item, why }));
}

const splitName = (n) => { const w = searchKey(n).split(" ").filter(Boolean); return { given: w[0] ?? "", last: w.length > 1 ? w[w.length - 1] : "" }; };

/** Who the note is about: { notePersonaId, entryPersonaId } (either null when there is nobody to propose). */
export function suggestSubject(notePersonas, entryPersonas) {
  const note = notePersonas.find((p) => p.role === "subject") ?? notePersonas.find((p) => !OFFICIAL.has(p.role)) ?? notePersonas[0] ?? null;
  if (!note) return { notePersonaId: null, entryPersonaId: null };
  const nn = splitName(note.nameAsWritten);
  let best = null, bestScore = -Infinity;
  for (const p of entryPersonas) {
    if (OFFICIAL.has(p.role)) continue;
    const en = splitName(p.nameAsWritten);
    let s = -2 * (SUBJECT_ROLE_RANK[p.role] ?? 5);
    if (nn.given && nn.given === en.given) s += 6;
    if (nn.last && nn.last === en.last) s += 2;
    if (note.sex && p.sex && note.sex !== p.sex) s -= 8;
    if (s > bestScore) { bestScore = s; best = p; }
  }
  return { notePersonaId: note.id, entryPersonaId: best?.id ?? null };
}

const linkedValue = (a, key) => (a?.normalizedValue && typeof a.normalizedValue === "object" ? a.normalizedValue[key] ?? null : null);

/** Every current note link in the library: { entryOf: Map noteRecordId→entryRecordId, notesOf: Map entryRecordId→[noteRecordId], subjectOf: Map notePersonaId→entryPersonaId }. */
export async function noteLinks(library) {
  const all = (await library.assertions.listByStatus("confirmed")).filter((a) => NOTE_PROPERTIES.includes(a.property));
  const superseded = new Set(all.map((a) => a.supersedesId).filter(Boolean));
  const entryOf = new Map(), notesOf = new Map(), subjectOf = new Map();
  for (const a of all) {
    if (superseded.has(a.id)) continue;
    if (a.property === "noteOn" && linkedValue(a, "recordId")) {
      const e = linkedValue(a, "recordId");
      entryOf.set(a.subjectId, e);
      notesOf.set(e, [...(notesOf.get(e) ?? []), a.subjectId]);
    }
    if (a.property === "noteSubjectOf" && linkedValue(a, "personaId")) subjectOf.set(a.subjectId, linkedValue(a, "personaId"));
  }
  return { entryOf, notesOf, subjectOf };
}

/** The confirmed "who the note is about" links, with the entry person's name: [{ notePersonaId, entryPersonaId, entryName }]. */
export async function noteSubjects(lib) {
  // read once (large-library performance, 2026-12-19): from one snapshot, not a read per value and per note
  const library = lib.searchIndex ? snapshotReader(await lib.searchIndex.snapshot({ includeWithdrawn: true })) : lib;
  const { subjectOf } = await noteLinks(library);
  const out = [];
  for (const [notePersonaId, entryPersonaId] of subjectOf) {
    const p = await library.records.getPersona(entryPersonaId);
    if (p) out.push({ notePersonaId, entryPersonaId, entryName: p.nameAsWritten });
  }
  return out;
}

const currentNote = async (library, subjectId, property) =>
  (await library.assertions.listCurrentBySubject(subjectId)).find((a) => a.property === property) ?? null;

async function withRun(library, parameters, fn) {
  const run = await library.runs.startRun({ processor: "manual", processorVersion: "note-link-1", parameters });
  try { const out = await fn(run); await library.runs.finishRun(run.id, "succeeded"); return out; }
  catch (e) { await library.runs.finishRun(run.id, "failed").catch(() => {}); throw e; }
}

/**
 * USER ACTION: this note is on that entry, and is about that person of the entry. Writes (or supersedes) the
 * note's `noteOn` and its subject's `noteSubjectOf`; another persona of the note that pointed somewhere is unlinked.
 */
export async function linkNote({ library, noteRecordId, entryRecordId, notePersonaId = null, entryPersonaId = null, decidedBy = "user" }) {
  const note = await library.records.getRecord(noteRecordId), entry = await library.records.getRecord(entryRecordId);
  if (!note) throw new Error(`No record ${noteRecordId}`);
  if (!entry) throw new Error(`No record ${entryRecordId}`);
  if (note.id === entry.id) throw new Error("A note cannot be on itself");
  const notePersonas = await library.records.personasOf(note.id), entryPersonas = await library.records.personasOf(entry.id);
  if (notePersonaId && !notePersonas.some((p) => p.id === notePersonaId)) throw new Error("That person is not in the note");
  if (entryPersonaId && !entryPersonas.some((p) => p.id === entryPersonaId)) throw new Error("That person is not in the entry the note is on");
  if (!!notePersonaId !== !!entryPersonaId) throw new Error("Give both persons, or neither");
  const citation = { regionId: note.regionIds[0] ?? null };
  return withRun(library, { action: "link-note", noteRecordId, entryRecordId }, async (run) => {
    const enter = async (subjectType, subjectId, property, originalValue, normalizedValue) => {
      const old = await currentNote(library, subjectId, property);
      const key = property === "noteOn" ? "recordId" : "personaId";
      if (old && linkedValue(old, key) === normalizedValue[key]) return old;
      if (!old && normalizedValue[key] == null) return null;
      return library.assertions.enterAsUser({ subjectType, subjectId, property, originalValue, normalizedValue, runId: run.id, citation, supersedesId: old?.id ?? null }, { decidedBy });
    };
    const on = await enter("record", note.id, "noteOn", recordLabel(entry, entryPersonas), { recordId: entry.id });
    for (const p of notePersonas) {
      if (p.id === notePersonaId) {
        const target = entryPersonas.find((x) => x.id === entryPersonaId);
        await enter("persona", p.id, "noteSubjectOf", target.nameAsWritten, { personaId: target.id });
      } else await enter("persona", p.id, "noteSubjectOf", "", { personaId: null });
    }
    return on;
  });
}

/** USER ACTION: the note is not on that entry after all (the links are superseded, history kept). */
export async function unlinkNote({ library, noteRecordId, decidedBy = "user" }) {
  const note = await library.records.getRecord(noteRecordId);
  if (!note) throw new Error(`No record ${noteRecordId}`);
  const citation = { regionId: note.regionIds[0] ?? null };
  return withRun(library, { action: "unlink-note", noteRecordId }, async (run) => {
    const clear = async (subjectType, subjectId, property, key) => {
      const old = await currentNote(library, subjectId, property);
      if (!old || linkedValue(old, key) == null) return;
      await library.assertions.enterAsUser({ subjectType, subjectId, property, originalValue: "", normalizedValue: { [key]: null }, runId: run.id, citation, supersedesId: old.id }, { decidedBy });
    };
    await clear("record", note.id, "noteOn", "recordId");
    for (const p of await library.records.personasOf(note.id)) await clear("persona", p.id, "noteSubjectOf", "personaId");
  });
}
