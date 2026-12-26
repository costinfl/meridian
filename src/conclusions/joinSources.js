/*
 * USER ACTION: two rows of the one list are the same work (2026-12-26). The first row's side is kept, with the words
 * the user chose; everything that named the other names it from now on. Works of the library are joined, not deleted
 * (sourceStore.join), and no evidence value changes (I1).
 */
import { repointSource } from "../models/sources.js";
import { sha256Hex } from "../evidence/index.js";
import { differing, putWords, saveWork, wordsOfSource, wordsOfWork } from "./sourceWords.js";

const both = (a, b, sep) => (a && b && a.trim() !== b.trim() ? `${a.trim()}${sep}${b.trim()}` : a || b || "");
const FILE = ["blobKey", "fileName", "mimeType", "fileMissing"];

/** Why these two cannot be joined, or "". */
export const cannotJoin = (a, b, library) => (!library && a.source?.blobKey && b.source?.blobKey && a.source.blobKey !== b.source.blobKey ? "Each has a file of its own. Switch the evidence layer on (Projects) to keep both files under one source." : "");

/**
 * @param {{ library|null, loadBlob, project, a, b (rows), words }} args   a is kept
 * @returns {Promise<{ project, done }>}  `done` for undoJoin
 */
export async function joinRows({ library, loadBlob, project, a, b, words }) {
  const why = cannotJoin(a, b, library);
  if (why) throw new Error(why);
  const keep = a.source ?? b.source, drop = a.source && b.source ? b.source : null;
  let work = a.work ?? b.work ?? null, joined = null, workWas = null;
  // a second file of its own goes under the work, where both are kept
  const second = drop?.blobKey && keep.blobKey && drop.blobKey !== keep.blobKey ? drop : null;
  const files = [];   // read and checked before anything is written
  if (second) for (const s of [second, keep]) {
    const blob = s.fileMissing ? null : await loadBlob(s.blobKey);
    if (!blob) { if (s === second) throw new Error(`The file ${s.fileName ?? ""} could not be read, so nothing was joined.`); continue; }
    const there = await library.copies.findBySha256(await sha256Hex(blob)), at = there?.sourceId ? await library.sources.get(there.sourceId) : null;
    if (at && ![a.work?.id, b.work?.id].includes(at.id)) throw new Error(`The file ${s.fileName ?? ""} belongs to another source in Documents (${at.title}), so nothing was joined. Change its source there first.`);
    files.push([s, blob]);
  }
  if (second && !work) work = await library.sources.create({ title: words.title, kind: words.kind || "other" });
  if (a.work && b.work && a.work.id !== b.work.id) joined = await library.sources.join(b.work.id, a.work.id);
  if (work) {
    const { title, kind, dateText, dateRange, repositoryId, callNumber, citation, url } = work;
    workWas = { id: work.id, words: { title, kind, dateText, dateRange, repositoryId, callNumber, citation, url } };
    work = await saveWork(library, work, words);
  }
  for (const [s, blob] of files) {
    const { copy } = await library.copies.registerFile(blob, { sourceId: work.id, fileName: s.fileName ?? "", mimeType: s.mimeType ?? blob.type ?? "", storage: { mode: "blob", blobKey: s.blobKey } });
    if (!copy.sourceId) await library.copies.update(copy.id, { sourceId: work.id });
  }

  let next = project;
  if (keep) {
    if (drop) next = repointSource(next, drop.id, keep.id);
    const withFile = drop?.blobKey && !keep.blobKey ? { ...Object.fromEntries(FILE.map((k) => [k, drop[k]])), type: drop.type } : {};
    const merged = drop ? { ...keep, ...withFile, description: both(keep.description, drop.description, "; "), text: both(keep.text, drop.text, "\n\n") || null, verified: !!keep.verified || !!drop.verified,
      linkedPersonIds: [...new Set([...(keep.linkedPersonIds ?? []), ...(drop.linkedPersonIds ?? [])])], linkedYearRange: keep.linkedYearRange ?? drop.linkedYearRange ?? null, tags: [...new Set([...(keep.tags ?? []), ...(drop.tags ?? [])])] } : keep;
    const full = { ...putWords(merged, words), ...(work ? { librarySourceId: work.id, workAt: work.updatedAt } : {}) };
    next = { ...next, sources: next.sources.filter((s) => s.id !== drop?.id).map((s) => (s.id === keep.id ? full : s)) };
  }
  return { project: next, done: { before: project, after: next, joined, workWas } };
}

const SKIP = ["updatedAt"];
/** Can this join still be undone exactly: nothing else in the project changed since? */
export const canUndo = (project, done) => !!done && [...new Set([...Object.keys(project), ...Object.keys(done.after)])].every((k) => SKIP.includes(k) || project[k] === done.after[k]);

/** Undo: the project as it was, the works apart again with their own words. A file filed under the work stays there. */
export async function undoJoin({ library, project, done }) {
  if (!canUndo(project, done)) throw new Error("Something else changed since, so this cannot be undone any more.");
  if (done.joined) await library.sources.unjoin(done.joined);
  if (done.workWas) await library.sources.update(done.workWas.id, done.workWas.words);
  const work = done.workWas ? await library.sources.get(done.workWas.id) : null;
  if (!work) return done.before;
  // its row was written just now: words that were left for the user to settle stay so, instead of looking corrected
  const repository = work.repositoryId ? (await library.repositories.get(work.repositoryId))?.name : "";
  return { ...done.before, sources: done.before.sources.map((s) => (s.librarySourceId === work.id ? { ...s, workAt: differing(wordsOfSource(s), wordsOfWork(work, repository)).length ? null : work.updatedAt } : s)) };
}
