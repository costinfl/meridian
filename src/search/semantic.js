import { libraryPassages, hashText } from "./passages.js";
import { filterOf, yearDays } from "./query.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";
import { embeddingKey } from "../evidence/repositories/embeddingStore.js";

// Search by meaning (semantic search, 2026-12-18). Passages (passages.js) are embedded by a model the page
// downloads only after the researcher asks for it; the model is injected (`embedder`, from src/workers/embedder.js),
// so search itself imports no model code and tests use a small fake one.
//
// Vectors are content-addressed (model + hash of the text) and stored in `evEmbeddings`: a sync embeds only the
// texts it has no vector for, so an update gives exactly the vectors a full rebuild would (I7). Search compares
// the query with every passage directly (a few ms for 100,000 passages).
//
// Which passages are shown was set on the Romanian test set (src/tests/fixtures/semantic/, with 10 more register
// lines) with the real model: a passage scoring at least MEANING_MIN and within MEANING_BAND of the best one. That
// found the wanted passage for 19 of 22 queries with about 5 passages shown per query; scores of right passages
// range widely (0.09 to 0.49), so a fixed threshold alone either hid them or showed many loose ones.

export const MEANING_MIN = 0.1;          // a passage below this is never shown
export const MEANING_BAND = 0.08;        // ... nor one further than this below the best passage of the search
export const MEANING_CLOSE = 0.4;        // the closeness bar is full from here
export const MAX_MEANING_HITS = 30;
export const BATCH = 16;

/** A unit vector as Int8 with its scale: x ≈ q * s. */
export function quantize(v) {
  let m = 0;
  for (const x of v) m = Math.max(m, Math.abs(x));
  const s = m / 127 || 1;
  const q = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) q[i] = Math.round(v[i] / s);
  return { q, s };
}
const dot = (qv, { q, s }) => { let t = 0; for (let i = 0; i < q.length; i++) t += q[i] * qv[i]; return t * s; };

/**
 * The meaning index of a library. `embedder`: { model, embed(texts, "passage" | "query") -> unit vectors }.
 * sync({ notes, onProgress }) brings the vectors up to date; search(q) gives [{ passage, score }] above MEANING_MIN.
 */
export function createMeaningIndex({ library, embedder }) {
  const model = embedder.model;
  let libraryList = [], notes = [];
  const vectors = new Map();   // hash -> { q, s }
  const list = () => [...libraryList, ...notes];

  async function load(hashes) {
    const want = hashes.filter((h) => !vectors.has(h));
    const rows = await library.embeddings.getMany(want.map((h) => embeddingKey(model, h)));
    for (const r of rows.values()) vectors.set(r.hash, { q: r.q, s: r.s });
  }
  async function embedMissing(passages, onProgress) {
    const texts = new Map();
    for (const p of passages) if (!vectors.has(p.hash) && !texts.has(p.hash)) texts.set(p.hash, p.text);
    const todo = [...texts];
    let done = 0;
    onProgress?.({ done, total: todo.length });
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const vecs = await embedder.embed(batch.map(([, t]) => t), "passage");
      const rows = batch.map(([hash], j) => ({ key: embeddingKey(model, hash), model, hash, ...quantize(vecs[j]) }));
      for (const r of rows) vectors.set(r.hash, { q: r.q, s: r.s });
      await library.embeddings.putMany(rows);
      done += batch.length;
      onProgress?.({ done, total: todo.length });
    }
    return todo.length;
  }
  const status = () => {
    const all = list();
    return { model, passages: all.length, embedded: all.filter((p) => vectors.has(p.hash)).length };
  };

  return {
    model,
    status,
    /** Rebuild the passage list from the library (and `notes`), load stored vectors, embed what is missing. */
    async sync({ notes: n = notes, onProgress } = {}) {
      notes = n;
      libraryList = libraryPassages(await library.searchIndex.snapshot());
      const all = list();
      await load([...new Set(all.map((p) => p.hash))]);
      const embedded = await embedMissing(all, onProgress);
      const used = new Set(all.map((p) => p.hash));
      for (const h of [...vectors.keys()]) if (!used.has(h)) vectors.delete(h);
      return { ...status(), newlyEmbedded: embedded };
    },
    /** Replace the project's passages (sent with each search); a few new ones are embedded at once. */
    async setNotes(n = []) {
      notes = n;
      await load([...new Set(n.map((p) => p.hash))]);
      const missing = n.filter((p) => !vectors.has(p.hash));
      if (missing.length && missing.length <= BATCH * 2) await embedMissing(missing);
    },
    async search(q) {
      const text = String(q ?? "").trim();
      if (!text) return [];
      const [qv] = await embedder.embed([text], "query");
      const out = [];
      for (const p of list()) {
        const v = vectors.get(p.hash);
        if (!v) continue;
        const score = dot(qv, v);
        if (score >= MEANING_MIN) out.push({ passage: p, score });
      }
      out.sort((a, b) => b.score - a.score || (a.passage.id < b.passage.id ? -1 : 1));
      return out.filter((x) => x.score >= out[0].score - MEANING_BAND);
    },
    /** Delete stored vectors no passage uses any more (on Rebuild index). Returns how many. */
    cleanup: () => library.embeddings.removeExcept(new Set(list().map((p) => embeddingKey(model, p.hash)))),
  };
}

/**
 * Meaning hits for a search, after the word hits: one per region or item (its best passage), none for a region the
 * word hits already show, through the same filters. `storedOf(regionId)` gives the word index's stored fields of
 * a region (its source, page, box, dates, places, status).
 */
export function meaningHits(scored, { filters = {}, storedOf, wordRegionIds = new Set(), limit = MAX_MEANING_HITS } = {}) {
  const { keep, dated } = filterOf(filters);
  const [d0, d1] = yearDays(filters.fromYear, filters.toYear);
  const libraryOnly = !!(filters.placeIds || filters.sourceKinds?.length || filters.sourceIds || filters.confirmedOnly);
  const kinds = filters.sourceKinds?.length ? new Set(filters.sourceKinds) : null;
  const scope = filters.sourceIds ? new Set(filters.sourceIds) : null;
  const out = [], used = new Set();
  const closeness = (score) => Math.max(0, Math.min(1, (score - MEANING_MIN) / (MEANING_CLOSE - MEANING_MIN)));
  for (const { passage: p, score } of scored) {
    if (out.length >= limit) break;
    const base = { meaning: true, score, closeness: closeness(score), passageKind: p.kind, snippet: [{ text: p.text, hit: false }] };
    if (p.kind === "text" || p.kind === "record") {
      const key = `region:${p.regionId}`;
      if (used.has(key) || wordRegionIds.has(p.regionId)) continue;
      const stored = storedOf(p.regionId);
      if (!stored || !keep(stored)) continue;
      used.add(key);
      out.push({ ...stored, ...base, id: p.regionId, regionId: p.regionId, ...(dated && stored.earliestDay == null ? { undated: true } : {}) });
    } else if (p.kind === "source") {
      if (used.has(p.id) || dated || filters.placeIds || filters.confirmedOnly) continue;
      if ((kinds && !kinds.has(p.sourceKind)) || (scope && !scope.has(p.sourceId))) continue;
      used.add(p.id);
      out.push({ ...base, id: p.id, sourceId: p.sourceId, sourceTitle: p.sourceTitle, sourceKind: p.sourceKind });
    } else {
      const key = p.open ? JSON.stringify(p.open) : p.id;
      if (used.has(key) || libraryOnly) continue;
      if (dated) {
        if (!Number.isInteger(p.year)) { if (filters.onlyDated) continue; }
        else if (toJdn(p.year, 12, 31, "gregorian") < d0 || toJdn(p.year, 1, 1, "gregorian") > d1) continue;
      }
      used.add(key);
      out.push({ ...base, id: p.id, label: p.label, noteKind: p.noteKind, open: p.open, year: p.year ?? null, ...(dated && !Number.isInteger(p.year) ? { undated: true } : {}) });
    }
  }
  return out;
}

// ---- meaning as a reason in Matches (PR #50 review, b) ----
// A record person's values (personaSentences) are compared with the notes of the person of the tree proposed for
// them (personNoteTexts): the note as a query, the record as a passage, like search. Only a reason shown on a
// proposal, never a score: short texts separate less well than search passages. With the real model, values alone
// (6 record values against 12 notes, in Romanian and English) gave right pairs from 0.07 to 0.48 and wrong ones up to
// 0.27: from 0.3 it said 5 right pairs (profesoru ~ "Profesor la gimnaziu" 0.37, ~ "Teacher at the gymnasium" 0.30;
// "a murit de holeră" ~ "A murit în epidemia de holeră" 0.48; negustor 0.35; Catolică ~ "Catholic family" 0.39) and
// no wrong one; it misses others (cârciumar ~ "ran the village inn"), so its absence means nothing.
export const MATCH_MEANING_MIN = 0.3;

/**
 * pairs: [{ id, values: [text] (the record person's), notes: [text] }] -> [{ id, score, note, value }] (the best
 * value and note of each pair; pairs under MATCH_MEANING_MIN left out). Vectors are kept in `evEmbeddings` like search's (a note as a query has its own key).
 */
export async function compareMeaning({ library, embedder, pairs }) {
  const model = embedder.model;
  const items = new Map();   // key -> { text, kind }
  const keyOf = (text, kind) => embeddingKey(model, kind === "query" ? hashText(`query|${text}`) : hashText(text));
  for (const p of pairs) {
    for (const v of p.values) items.set(keyOf(v, "passage"), { text: v, kind: "passage" });
    for (const n of p.notes) items.set(keyOf(n, "query"), { text: n, kind: "query" });
  }
  const vecs = new Map();
  for (const [k, r] of await library.embeddings.getMany([...items.keys()])) vecs.set(k, r);
  for (const kind of ["passage", "query"]) {
    const todo = [...items].filter(([k, it]) => it.kind === kind && !vecs.has(k));
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const out = await embedder.embed(batch.map(([, it]) => it.text), kind);
      const rows = batch.map(([key], j) => ({ key, model, hash: key.slice(model.length + 1), ...quantize(out[j]) }));
      rows.forEach((r) => vecs.set(r.key, r));
      await library.embeddings.putMany(rows);
    }
  }
  const sim = (a, b) => { let t = 0; for (let i = 0; i < a.q.length; i++) t += a.q[i] * b.q[i]; return t * a.s * b.s; };
  const result = [];
  for (const p of pairs) {
    let best = null;
    for (const v of p.values) {
      const rec = vecs.get(keyOf(v, "passage"));
      for (const n of p.notes) { const score = sim(vecs.get(keyOf(n, "query")), rec); if (!best || score > best.score) best = { score, note: n, value: v.replace(/^[^:]*: /, "") }; }
    }
    if (best && best.score >= MATCH_MEANING_MIN) result.push({ id: p.id, ...best });
  }
  return result;
}
