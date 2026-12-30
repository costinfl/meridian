/*
 * One list of sources (2026-12-26): the project's sources and the works of the evidence library, each work once.
 * A row belongs to the project when it is one of its sources, or when an accepted record or an attached value of the
 * project comes from it. Two rows that may be the same work are offered, never joined here (I6). Pure.
 */
import { editDistance, followJoined, searchKey } from "../evidence/index.js";
import { citedBy, referenceOf } from "../models/sources.js";
import { currentLinks } from "./personaLinks.js";
import { evidenceSeedsOf } from "./evidenceSeeds.js";
import { isIndexCopy } from "./indexRecords.js";
import { isFindingCopy } from "./findingRecords.js";
import { differing, wordsOfSource, wordsOfWork } from "./sourceWords.js";

const map = (l) => new Map((l ?? []).map((x) => [x.id, x]));

/** The works this project's accepted records and attached values come from: Map(work id → Set(record id)). */
export function usedWorks(project, snapshot) {
  const out = new Map();
  if (!snapshot) return out;
  const personas = map(snapshot.personas), records = map(snapshot.records), regions = map(snapshot.regions), pages = map(snapshot.pages), copies = map(snapshot.copies), works = map(snapshot.sources), assertions = map(snapshot.assertions);
  const take = (recordId, sourceId = null) => {
    const r = records.get(recordId), copy = r && copies.get(pages.get(regions.get(r.regionIds?.[0])?.pageId)?.copyId), work = followJoined(works, copy?.sourceId ?? sourceId);
    if (!work) return;
    if (!out.has(work.id)) out.set(work.id, new Set());
    if (r) out.get(work.id).add(r.id);
  };
  for (const l of currentLinks(project)) if (l.status === "accepted") take(personas.get(l.personaId)?.recordId);
  for (const id of evidenceSeedsOf({ people: project?.people, conclusionEvidence: (project?.conclusionEvidence ?? []).filter((e) => !e.detachedAt) }).assertionIds) {
    const a = assertions.get(id);
    if (a) take(a.subjectType === "record" ? a.subjectId : personas.get(a.subjectId)?.recordId, a.citation?.sourceId);
  }
  return out;
}

/**
 * @param repositories  Map(id → name)
 * @returns rows by title: { key, source|null, work|null, words, mine (of this project), cited, records, files:
 *   [{ name, blobKey, copyId, missing }], indexEntries, differ: fields worded otherwise in the library }
 */
export function sourceRows(project, snapshot = null, repositories = new Map()) {
  const works = map(snapshot?.sources), used = usedWorks(project, snapshot), copiesOf = new Map(), taken = new Set(), rows = [];
  for (const c of snapshot?.copies ?? []) if (c.sourceId && !c.supersededByCopyId) copiesOf.set(c.sourceId, [...(copiesOf.get(c.sourceId) ?? []), c]);
  const add = (source, work) => {
    const words = source ? wordsOfSource(source) : wordsOfWork(work, repositories.get(work.repositoryId));
    const copies = work ? copiesOf.get(work.id) ?? [] : [], entries = copies.filter(isIndexCopy).length, docs = copies.filter((c) => !isIndexCopy(c) && !isFindingCopy(c));
    const files = docs.map((c) => ({ name: [c.fileName, c.label].filter(Boolean).join(" · "), blobKey: c.storage?.mode === "blob" ? c.storage.blobKey : null, copyId: c.id, mimeType: c.mimeType, missing: false }));
    if (source?.fileName && !files.some((f) => f.blobKey && f.blobKey === source.blobKey)) files.unshift({ name: source.fileName, blobKey: source.blobKey, copyId: null, mimeType: source.mimeType, missing: !!source.fileMissing || !source.blobKey });
    rows.push({ key: source?.id ?? work.id, source, work, words, mine: !!source || used.has(work.id), cited: source ? citedBy(project, source.id) : 0, records: work ? used.get(work.id)?.size ?? 0 : 0, files,
      indexEntries: entries, findings: copies.length - docs.length - entries, differ: source && work ? differing(words, wordsOfWork(work, repositories.get(work.repositoryId))) : [] });
  };
  for (const s of project?.sources ?? []) { const w = s.librarySourceId ? followJoined(works, s.librarySourceId) : null; if (w) taken.add(w.id); add(s, w); }
  for (const w of works.values()) if (!w.joinedIntoId && !taken.has(w.id)) add(null, w);
  return rows.sort((a, b) => a.words.title.localeCompare(b.words.title) || (a.key < b.key ? -1 : 1));
}

/** The rows a search and a filter leave. `show`: "" | "verified" | "uncited" | "files" | "linked"; `kind`: a kind, or "". */
export function filterRows(rows, { text = "", kind = "", show = "", all = false } = {}) {
  const wanted = searchKey(text).split(" ").filter(Boolean);
  return rows.filter((r) => (all || r.mine) && (!kind || kindOf(r) === kind)
    && (show === "verified" ? r.source?.verified : show === "uncited" ? !r.cited && !r.records : show === "files" ? r.files.some((f) => !f.missing) : true)
    && (!wanted.length || ((said) => wanted.every((w) => said.includes(w)))(searchKey([r.words.title, r.words.date, r.words.repository, referenceOf(r.words.callNumber), r.words.citation, r.source?.description, r.source?.text, ...r.files.map((f) => f.name)].filter(Boolean).join(" ")))));
}
const KIND_OF_TYPE = { document: "archival-document", image: "image", url: "web" };
export const kindOf = (row) => row.words.kind || KIND_OF_TYPE[row.source?.type] || "other";

const idsOf = (row) => [row.source?.id, row.work?.id].filter(Boolean);
const told = (project, a, b) => (project?.notSameSources ?? []).some(([x, y]) => (idsOf(a).includes(x) && idsOf(b).includes(y)) || (idsOf(a).includes(y) && idsOf(b).includes(x)));
/** Does anything say that these are two works: another date, archive, reference or address? (The kind may be a guess.) */
const apart = (a, b) => differing(a.words, b.words).some((d) => !["title", "kind", "citation"].includes(d.field) && !(["date", "repository"].includes(d.field) && searchKey(d.mine) === searchKey(d.theirs)));

// a word that tells works apart, however alike the rest: a number, a volume letter, a Roman numeral
const tells = (w) => /\d/.test(w) || w.length < 2 || /^[ivxlcdm]+$/.test(w);
// the letters of a word as bits: each changed letter alters two of them at most, so most words need no closer look
const lettersOf = (w) => { let m = 0; for (let i = 0; i < w.length; i++) m |= 1 << (w.charCodeAt(i) % 31); return m; };
const bits = (m) => { let n = 0; for (let x = m; x; x &= x - 1) n++; return n; };
const misspelt = (x, y) => { const max = Math.min(x.length, y.length) < 8 ? 1 : 2; return Math.min(x.length, y.length) > 4 && editDistance(x, y, max) <= max; };
/**
 * Rows with nearly the same title (PR #69 review, a): the same words in another order or run together, one word
 * misspelt, or one word missing. Titles are filed under their words with each one left out, so only titles that share
 * all the others are compared.
 */
function nearTitles(rows, visit) {
  const files = new Map(), file = (k, x) => { if (!files.has(k)) files.set(k, []); files.get(k).push(x); };
  for (const row of rows) {
    const words = searchKey(row.words.title).split(" ").filter(Boolean).sort();
    if (!words.length || row.words.title === "Untitled source") continue;
    file(words.join(" "), { row, out: null, n: words.length });
    file(`=${searchKey(row.words.title).replace(/ /g, "")}`, { row, out: null, n: 2 });
    words.forEach((w, i) => { if (!tells(w) && words[i - 1] !== w) file(words.filter((_, j) => j !== i).join(" "), { row, out: w, has: lettersOf(w), n: words.length - 1 }); });
  }
  for (const list of files.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const x = list[i], y = list[j];
    if (x.row === y.row) continue;
    // one word missing says little when only one other is left
    if (x.out && y.out ? bits(x.has ^ y.has) <= 4 && misspelt(x.out, y.out) : x.out || y.out ? x.n > 1 : true) visit(x.row, y.row);
  }
}

/**
 * Pairs that may be one work: [{ a, b, why: "title" | "file" | "work" | "near" }], the certain signs first; "near" is a
 * weaker one, nearly the same title, and not of two kinds. At least one of them is of this project (or
 * `all`), each row in at most one pair at a time. `sameFile(a, b)`: known to hold the same file.
 */
export function likelyPairs(rows, project, { all = false, sameFile = () => false } = {}) {
  const out = [], busy = new Set(), groups = new Map();
  const open = (a, b) => a !== b && !busy.has(a.key) && !busy.has(b.key) && (all || a.mine || b.mine) && !told(project, a, b);
  const take = (a, b, why) => { busy.add(a.key); busy.add(b.key); out.push({ ...(b.source && !a.source ? { a: b, b: a } : { a, b }), why }); };
  const put = (k, r) => { if (k) groups.set(k, [...(groups.get(k) ?? []), r]); };
  for (const r of rows) {
    if (r.work) put(`w|${r.work.id}`, r);
    if (r.words.title && r.words.title !== "Untitled source") put(`t|${searchKey(r.words.title)}`, r);
    for (const f of r.files) { if (f.blobKey) put(`b|${f.blobKey}`, r); if (f.name && f.blobKey) put(`f|${f.name.toLowerCase()}`, r); }
  }
  for (const [k, list] of [...groups].sort(([a], [b]) => "wbtf".indexOf(a[0]) - "wbtf".indexOf(b[0]))) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (!open(a, b) || (k[0] === "f" && !sameFile(a, b)) || (k[0] !== "w" && apart(a, b))) continue;
    take(a, b, k[0] === "t" ? "title" : k[0] === "w" ? "work" : "file");
  }
  const kinds = (a, b) => [a, b].every((r) => r.words.kind && r.words.kind !== "other") && a.words.kind !== b.words.kind;
  nearTitles(rows, (a, b) => { if (open(a, b) && !apart(a, b) && !kinds(a, b)) take(a, b, "near"); });
  return out;
}

/** Rows whose files have one name and are stored apart: worth comparing byte by byte. [[a, b, blobKeyA, blobKeyB]] */
export function filesToCompare(rows, limit = 20) {
  const byName = new Map(), out = [];
  for (const r of rows) for (const f of r.files) if (f.blobKey && f.name) byName.set(f.name.toLowerCase(), [...(byName.get(f.name.toLowerCase()) ?? []), [r, f.blobKey]]);
  for (const l of byName.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length && out.length < limit; j++) if (l[i][0] !== l[j][0] && l[i][1] !== l[j][1] && (l[i][0].mine || l[j][0].mine)) out.push([l[i][0], l[j][0], l[i][1], l[j][1]]);
  return out;
}

/** The project that remembers that two rows are not the same work. */
export const notTheSame = (project, a, b) => ({ ...project, notSameSources: [...(project.notSameSources ?? []), [idsOf(a)[0], idsOf(b)[0]]] });

const TYPE_OF_KIND = { web: "url", image: "image" };
/** A source of the project made from a work of the library. */
export const sourceOfWork = (row, create) => create({ id: `work-${row.work.id}`, type: TYPE_OF_KIND[row.work.kind] === "url" && row.words.url ? "url" : "text", ...row.words, url: row.words.url || null, librarySourceId: row.work.id, workAt: row.work.updatedAt });
