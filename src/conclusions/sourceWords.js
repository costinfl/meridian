/*
 * The words a source of the project and its work in the evidence library share (one list of sources, 2026-12-26):
 * title, kind, date, archive, archive reference, citation, web address. The project keeps its own copy, so that a
 * bundle reads the same without the library (ADR-0002); saving the form writes both. `source.workAt` is the work's
 * `updatedAt` when the two last agreed: a work changed since then (in another project) is taken over when the project
 * is opened; anything else that differs is left for the user (I6). An empty field never replaces a filled one.
 */
const clean = (v) => String(v ?? "").trim();
const CALL = ["fond", "inventory", "file"];
const cleanCall = (c) => Object.fromEntries(CALL.map((k) => [k, clean(c?.[k])]));
const hasCall = (c) => CALL.some((k) => clean(c?.[k]));

/** What each field is called. */
export const WORD_FIELDS = [["title", "Title"], ["kind", "Kind"], ["date", "Date"], ["repository", "Archive"], ["callNumber", "Reference"], ["citation", "Citation"], ["url", "Web address"]];

export const wordsOfSource = (s) => ({ title: clean(s?.title), kind: s?.kind ?? "", date: clean(s?.date), repository: clean(s?.repository), callNumber: cleanCall(s?.callNumber), citation: clean(s?.citation), url: clean(s?.url) });
export const wordsOfWork = (w, repository = "") => ({ title: clean(w?.title), kind: w?.kind ?? "", date: clean(w?.dateText), repository: clean(repository), callNumber: cleanCall(w?.callNumber), citation: clean(w?.citation), url: clean(w?.url) });

const empty = (k, v) => (k === "callNumber" ? !hasCall(v) : !v);
const same = (k, a, b) => (k === "callNumber" ? CALL.every((c) => a[c] === b[c]) : a === b);
/** The fields where both say something and it is not the same: [{ field, label, mine, theirs }]. */
export const differing = (mine, theirs) => WORD_FIELDS.filter(([k]) => !empty(k, mine[k]) && !empty(k, theirs[k]) && !same(k, mine[k], theirs[k])).map(([field, label]) => ({ field, label, mine: mine[field], theirs: theirs[field] }));
/** `first`, with what it leaves empty from `second`. */
export const filledFrom = (first, second) => Object.fromEntries(WORD_FIELDS.map(([k]) => [k, empty(k, first[k]) ? second[k] : first[k]]));

/** The words as the project stores them, on this source; the same object when nothing changes. */
export function putWords(source, words) {
  const was = wordsOfSource(source), patch = {};
  for (const [k] of WORD_FIELDS) if (!same(k, was[k], words[k])) patch[k] = k === "url" ? words.url || null : words[k];
  return Object.keys(patch).length ? { ...source, ...patch } : source;
}

const ISO_PREFIX = /^\d{4}(-\d{2}(-\d{2})?)?$/;
/** Write the words to the work (not evidence: they describe it). `was`: its row before. Returns its new row. */
export async function saveWork(library, work, words) {
  let repositoryId = null;
  if (words.repository) {
    const now = work.repositoryId ? await library.repositories.get(work.repositoryId) : null;
    repositoryId = (now && clean(now.name) === words.repository ? now : (await library.repositories.findByName(words.repository)) ?? (await library.repositories.create({ name: words.repository, kind: words.kind === "web" ? "online" : "archive" }))).id;
  }
  return library.sources.update(work.id, { title: words.title, ...(words.kind ? { kind: words.kind } : {}), repositoryId, callNumber: words.callNumber, citation: words.citation, url: words.url,
    ...(words.date !== clean(work.dateText) ? { dateText: words.date, dateRange: ISO_PREFIX.test(words.date) ? { from: words.date, to: words.date } : null } : {}) });
}

/**
 * The project with what other projects corrected since (the same object when there is nothing).
 * @param works  Map(id asked → { work, repository }) for the project's linked sources: the work, or the one it was joined into
 * @returns {{ project, differ: Map(sourceId → differing fields) }}
 */
export function takeOver(project, works) {
  const differ = new Map();
  const sources = (project.sources ?? []).map((s) => {
    const hit = s.librarySourceId ? works.get(s.librarySourceId) : null;
    if (!hit?.work) return s;
    const mine = wordsOfSource(s), theirs = wordsOfWork(hit.work, hit.repository), fields = differing(mine, theirs);
    let next = s.librarySourceId === hit.work.id ? s : { ...s, librarySourceId: hit.work.id };
    if (fields.length && !(s.workAt && hit.work.updatedAt > s.workAt)) { differ.set(s.id, fields); return next; }
    next = putWords(next, filledFrom(theirs, mine));
    return next.workAt === hit.work.updatedAt ? next : { ...next, workAt: hit.work.updatedAt };
  });
  return { project: sources.some((s, i) => s !== project.sources[i]) ? { ...project, sources } : project, differ };
}

/** The works of the project's linked sources, as `takeOver` reads them. */
export async function worksOf(library, project) {
  const out = new Map(), names = new Map();
  for (const id of new Set((project?.sources ?? []).map((s) => s.librarySourceId).filter(Boolean))) {
    const work = await library.sources.get(id), r = work?.repositoryId;
    if (r && !names.has(r)) names.set(r, (await library.repositories.get(r))?.name ?? "");
    if (work) out.set(id, { work, repository: r ? names.get(r) : "" });
  }
  return out;
}
