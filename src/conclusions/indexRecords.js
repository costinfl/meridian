// Archives index entries saved as records (reviewer's choices, 2026-12-17): an entry found in the Arhivele Naționale
// name indexes (through Stare Civilă IDX Finder, src/archives/idxIndex.js) is saved as a lead. It fits the evidence
// model as any record does (I2: a record cites a region):
//   repository  Arhivele Naționale ale României (one)
//   source      the register (one per register: its title, call number and Archives page)
//   copy        the entry as published, a small JSON file (identity = its bytes: the same entry saved twice is one copy)
//   page        one page and its whole-page region, which the record and its values cite
//   record      kind from the entry's event; one persona, the name as printed
//   values      name, date and place as printed, PROPOSED (agent `import`) until the researcher confirms them (I6)
// The data is the Archives' under CC BY-NC-ND 4.0: nothing printed is changed; corrections are assertions.

import { writeRecords, defaultCalendar, recordsOfPage, sha256Hex, fuzzyDate } from "../evidence/index.js";
import { recordUrl, ATTRIBUTION, ARCHIVES_SITE, entryKey, fold } from "../archives/idxIndex.js";
import { addLink, currentLinkFor } from "./personaLinks.js";

export const IDX_MIME = "application/vnd.meridian.idx-entry+json";
export const IDX_FORMAT = "meridian-idx-entry-1";
export const INDEX_LINK_METHOD = "idx-index";   // = INDEX_METHOD in matching.js (Matches lists these candidates)
export const ARCHIVES_NAME = "Arhivele Naționale ale României";
export const isIndexCopy = (copy) => copy?.mimeType === IDX_MIME;

const PARISH = ["mitric", "botez", "parohi", "biseric", "cununati si morti"];
/** "parish-register" or "civil-register", from the register's title. */
export function registerKind(title) {
  const t = fold(title ?? "");
  return PARISH.some((w) => t.includes(w)) ? "parish-register" : "civil-register";
}

/** The record kind and the persona's role for an entry (its event as IDX Finder files it: b / m / d / o). */
export function recordKindOf(entry) {
  const parish = registerKind(entry.register?.title) === "parish-register";
  const ev = fold(entry.event ?? "");
  switch (entry.kind) {
    case "b": return { kind: parish || ev.includes("botez") ? "baptism" : "birth", role: "child" };
    case "m": return { kind: "marriage", role: "subject" };
    case "d": return { kind: parish || /inmor|ingrop/.test(ev) ? "burial" : "death", role: "deceased" };
    default:
      if (ev.includes("divort")) return { kind: "divorce", role: "subject" };
      if (ev.includes("adopti")) return { kind: "adoption", role: "subject" };
      if (ev.includes("botez")) return { kind: "baptism", role: "child" };
      return { kind: "other", role: "subject" };
  }
}

/** The entry's date as { year, month, day, asWritten } from its sort date, or null. */
function dateOf(entry) {
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(entry.sortDate ?? "");
  if (!m) return null;
  const year = Number(m[1]), month = m[2] ? Number(m[2]) : null, day = m[3] ? Number(m[3]) : null;
  const asWritten = String(entry.date || entry.year || m[0]).trim();
  // Julian before 1919, as Meridian reads dates: the indexes copy the registers' dates as written (PR #44 review, a)
  return { year, month, day, asWritten, calendar: defaultCalendar(year, month, day) };
}

/** The file saved for an entry: what was published, nothing derived but the register's identification. */
export function entryFile(entry) {
  const reg = entry.register;
  return {
    format: IDX_FORMAT,
    entry: { registerId: entry.registerId, name: entry.name, place: entry.place, event: entry.event, date: entry.date, year: entry.year, act: entry.act, page: entry.page, image: entry.image },
    register: reg ? { call: reg.call, title: reg.title, years: reg.years, county: reg.county } : null,
    recordUrl: recordUrl(entry.registerId),
    attribution: ATTRIBUTION,
    via: "Stare Civilă IDX Finder (https://www.costinfl.dev/stare-civila-idx-finder/)",
  };
}

const bytesOf = (s) => new TextEncoder().encode(s);
/** "idx-entry-<registerId>-<12 hex of the entry key>.json": the same entry always has the same name. */
export async function entryFileName(entry) {
  return `idx-entry-${entry.registerId}-${(await sha256Hex(bytesOf(entryKey(entry)))).slice(0, 12)}.json`;
}

/** The saved index copies: Map fileName → copy. */
async function savedCopies(library) {
  return new Map((await library.copies.listCurrent()).filter(isIndexCopy).map((c) => [c.fileName, c]));
}

/** The record saved for an index copy: { copy, pageId, regionId, record, personaId } or null. */
export async function savedRecordOf(library, copy) {
  const [page] = await library.pages.listPages(copy.id);
  if (!page) return null;
  const [item] = await recordsOfPage(library, page.id);
  return { copy, pageId: page.id, regionId: item?.regionId ?? null, record: item?.record ?? null, personaId: item?.personas?.[0]?.persona.id ?? null, item: item ?? null };
}

/** Which of these entries are saved already: Map entryKey → savedRecordOf(...) (read-only). */
export async function savedEntries(library, entries) {
  const copies = await savedCopies(library);
  const out = new Map();
  for (const e of entries) {
    const copy = copies.get(await entryFileName(e));
    if (copy) out.set(entryKey(e), await savedRecordOf(library, copy));
  }
  return out;
}

/** The saved file of an index copy (the entry as published), or null. */
export async function readEntryFile({ storage, copy }) {
  if (!isIndexCopy(copy) || copy.storage?.mode !== "blob") return null;
  const blob = await storage.loadBlob(copy.storage.blobKey);
  if (!blob) return null;
  return JSON.parse(typeof blob === "string" ? blob : await blob.text());
}

async function archivesRepository(library) {
  return (await library.repositories.findByName(ARCHIVES_NAME))
    ?? library.repositories.create({ name: ARCHIVES_NAME, kind: "archive", url: ARCHIVES_SITE });
}

async function registerSource(library, entry, repositoryId) {
  const url = recordUrl(entry.registerId);
  const existing = (await library.sources.list()).find((s) => s.url === url);
  if (existing) return existing;
  const reg = entry.register;
  return library.sources.create({
    kind: registerKind(reg?.title), title: reg?.title?.trim() || `Register ${entry.registerId}`, url, repositoryId,
    dateText: reg?.years ?? "", placeText: reg?.county ?? "",
    callNumber: { file: reg?.call ?? "" },
    citation: `${reg?.title ?? "Register"}, ${reg?.call ?? entry.registerId}${reg?.county ? `, ${reg.county}` : ""}. ${url}. ${ATTRIBUTION}.`,
  });
}

/**
 * USER ACTION: save Archives index entries as records whose values are proposed. With `linkTo` (a tree person's id)
 * and a project, the new persona is proposed for that person as a CANDIDATE link (accepted in Matches, never here).
 * An entry saved before is not saved again (reported `already`).
 * @param {{ library, storage, project?, entries: object[], linkTo?: string, generatedAt?: string }} a
 * @returns {Promise<{ project, saved: [{ entry, already, copyId, pageId, regionId, recordId, personaId }], linked: number }>}
 */
export async function saveIndexEntries({ library, storage, project = null, entries, linkTo = null, generatedAt = null }) {
  if (!entries?.length) throw new Error("no index entries to save");
  const repository = await archivesRepository(library);
  const copies = await savedCopies(library);
  const saved = [];
  let next = project, linked = 0;
  for (const entry of entries) {
    const fileName = await entryFileName(entry);
    let result;
    if (copies.has(fileName)) {
      const s = await savedRecordOf(library, copies.get(fileName));
      result = { entry, already: true, copyId: s.copy.id, pageId: s.pageId, regionId: s.regionId, recordId: s.record?.id ?? null, personaId: s.personaId };
    } else {
      const source = await registerSource(library, entry, repository.id);
      const text = JSON.stringify(entryFile(entry), null, 1);
      const blobKey = `idx_${fileName}`;
      await storage.saveBlob(blobKey, new Blob([text], { type: IDX_MIME }));
      const { copy } = await library.copies.registerFile(bytesOf(text), {
        sourceId: source.id, fileName, mimeType: IDX_MIME, storage: { mode: "blob", blobKey },
        accessedViaRepositoryId: repository.id, accessUrl: recordUrl(entry.registerId), accessedAt: generatedAt ?? new Date().toISOString(),
      });
      copies.set(fileName, copy);
      const { page, wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, label: entry.page ? `register page ${entry.page}` : "index entry", width: 1, height: 1 });
      const run = await library.runs.startRun({ processor: "import", processorVersion: "idx-finder-1", parameters: { registerId: entry.registerId, entry: entryKey(entry), act: entry.act ?? "", image: entry.image ?? "", generatedAt } });
      try {
        const { kind, role } = recordKindOf(entry);
        const date = dateOf(entry);
        const assertions = [{ subject: "p", property: "name", originalValue: String(entry.name).trim() }];
        if (date) assertions.push({ subject: "record", property: "event.date", originalValue: date.asWritten, normalizedValue: fuzzyOf(date) });
        else if (String(entry.date || entry.year).trim()) assertions.push({ subject: "record", property: "x-event.date-unparsed", originalValue: String(entry.date || entry.year).trim() });
        if (String(entry.place ?? "").trim()) assertions.push({ subject: "record", property: "event.place", originalValue: String(entry.place).trim() });
        const { written } = await writeRecords({
          library, runId: run.id, regionId: wholePageRegion.id,
          records: [{ kind, box: null, event: date ? fuzzyOf(date) : null, personas: [{ key: "p", nameAsWritten: String(entry.name).trim() || "Unnamed", role }], assertions }],
          addAssertion: (input) => library.assertions.propose(input),
        });
        await library.runs.finishRun(run.id, "succeeded");
        const w = written[0];
        result = { entry, already: false, copyId: copy.id, pageId: page.id, regionId: wholePageRegion.id, recordId: w.record.id, personaId: w.personas[0].id };
      } catch (e) {
        await library.runs.finishRun(run.id, "failed").catch(() => {});
        throw e;
      }
    }
    if (linkTo && next && result.personaId) {
      const after = proposeIndexLink(next, linkTo, result.personaId);
      if (after !== next) { next = after; linked += 1; }
    }
    saved.push(result);
  }
  return { project: next, saved, linked };
}

const fuzzyOf = (d) => fuzzyDate({ asWritten: d.asWritten, year: d.year, month: d.month, day: d.day, calendar: d.calendar });

/** The candidate link of a saved entry's persona to a tree person (unchanged project when there is a link already). */
export function proposeIndexLink(project, personId, personaId) {
  if (currentLinkFor(project, personId, personaId)) return project;
  return addLink(project, { personId, personaId, method: INDEX_LINK_METHOD, rationale: "Saved from the Archives index for this person" }).project;
}

/**
 * Matches → Search the Archives indexes: who was searched, as they were then (PR #45 review, a). Kept on the project:
 * project.archivesSearch = { at, searched: { personId: searchPrint } }. Not a decision about evidence: it only says
 * which people the next run can skip.
 */
export function indexSearchState(project) {
  return { at: project?.archivesSearch?.at ?? null, searched: project?.archivesSearch?.searched ?? {} };
}
export function recordIndexSearch(project, prints, at = new Date().toISOString()) {
  return { ...project, archivesSearch: { at, searched: { ...indexSearchState(project).searched, ...prints } } };
}
export function forgetIndexSearch(project) {
  return { ...project, archivesSearch: { at: indexSearchState(project).at, searched: {} } };
}

// Saved entries against the index (part C): IDX Finder's data is rebuilt as the Archives publish or correct their
// files, so a saved row may have changed or gone. Read-only: nothing saved is changed; a changed row can be saved as a
// new lead (saveIndexEntries), the old one stays.
const SAME_FIELDS = [["name", "name"], ["date", "date"], ["place", "place"], ["act", "act"], ["page", "register page"], ["image", "image"]];
const norm = (v) => String(v ?? "").trim();

/**
 * The saved index entries: [{ copy, entry, register, recordId, withdrawn }] (their files as saved); `withdrawn` when
 * its record is withdrawn.
 */
export async function savedIndexFiles({ library, storage }) {
  const out = [];
  for (const copy of (await library.copies.listCurrent()).filter(isIndexCopy)) {
    const file = await readEntryFile({ storage, copy }).catch(() => null);
    if (!file?.entry) continue;
    const s = await savedRecordOf(library, copy).catch(() => null);
    let recordId = s?.record?.id ?? null, withdrawn = false;
    if (!recordId && s?.pageId) {   // withdrawn (PR #47 review, b): still checked, and can be restored
      const [w] = await recordsOfPage(library, s.pageId, { withdrawn: true });
      if (w?.record) { recordId = w.record.id; withdrawn = true; }
    }
    out.push({ copy, entry: file.entry, register: file.register ?? null, recordId, withdrawn });
  }
  return out;
}

/**
 * Compare the saved entries with the index as it is now, one register file per register.
 * @returns {Promise<{ checked, unchanged, changed: [{ copy, entry, now, fields: [{ label, was, is }] }], gone: [{ copy, entry }], failed, generatedAt }>}
 */
export async function checkSavedEntries({ library, storage, idx, onProgress = null }) {
  const files = await savedIndexFiles({ library, storage });
  const byRegister = new Map();
  for (const f of files) { const r = f.entry.registerId; if (!byRegister.has(r)) byRegister.set(r, []); byRegister.get(r).push(f); }
  const out = { checked: files.length, unchanged: 0, changed: [], gone: [], failed: 0, generatedAt: (await idx.manifest()).generated_at ?? null };
  let n = 0;
  for (const [registerId, list] of byRegister) {
    onProgress?.(++n, byRegister.size);
    let rows;
    try { rows = await idx.registerRows(registerId); } catch { out.failed += list.length; continue; }
    const keys = new Set(rows.map(entryKey));
    for (const f of list) {
      if (keys.has(entryKey(f.entry))) { out.unchanged += 1; continue; }
      const e = f.entry;
      const now = rows.find((r) => norm(r.act) && norm(r.act) === norm(e.act) && norm(r.image) === norm(e.image))
        ?? rows.find((r) => fold(norm(r.name)) === fold(norm(e.name)) && norm(r.date) === norm(e.date));
      if (!now) { out.gone.push(f); continue; }
      const fields = SAME_FIELDS.filter(([k]) => norm(now[k]) !== norm(e[k])).map(([k, label]) => ({ label, was: norm(e[k]), is: norm(now[k]) }));
      out.changed.push({ ...f, now, fields });
    }
  }
  return out;
}

/** The last check (kept on the project; not a decision): { at, generatedAt } or null. */
export const indexCheckState = (project) => project?.archivesCheck ?? null;
export const recordIndexCheck = (project, generatedAt, at = new Date().toISOString()) => ({ ...project, archivesCheck: { at, generatedAt } });
