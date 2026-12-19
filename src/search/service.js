import { loadIndex, rebuildIndex, updateIndex } from "./indexer.js";
import { runQuery } from "./query.js";
import { createMeaningIndex, meaningHits, compareMeaning } from "./semantic.js";
import { placeNameCore } from "../evidence/domain/placeLink.js";
import { searchKey } from "../evidence/domain/normalize.js";

// One search service per library: keeps the index in memory, loads it from the store, rebuilds it when missing.
// Used inside the search worker (src/workers/search.worker.js) or, without workers, directly in the page.
// `loadEmbedder({ onProgress })` (optional) loads the model for search by meaning; it is called only by the
// meaningPrepare operation, which the page sends after the researcher asked for it.
export function createSearchService(library, { now = () => Date.now(), loadEmbedder = null } = {}) {
  let state = null;   // { index, docCount, builtAt }
  let embedder = null, meaning = null, preparing = null;
  const storedOf = (id) => (state?.index.has(id) ? state.index.getStoredFields(id) : null);
  return {
    /** The index, from memory, the store, or a rebuild. Returns { docCount, builtAt, rebuilt, ms }. */
    async ensure() {
      const t = now();
      let rebuilt = false;
      if (!state) state = await loadIndex(library);
      if (!state) { state = await rebuildIndex(library); rebuilt = true; }
      return { docCount: state.index.documentCount, builtAt: state.builtAt, rebuilt, ms: now() - t };
    },
    async rebuild() {
      const t = now();
      state = await rebuildIndex(library);
      if (meaning) { await (preparing ?? meaning.sync()); await meaning.cleanup(); }   // vectors no passage uses any more
      return { docCount: state.index.documentCount, builtAt: state.builtAt, rebuilt: true, ms: now() - t };
    },
    /** Load or build, then apply changes made since the index was built. Returns { docCount, builtAt, changed, full, ms }. */
    async update() {
      const t = now();
      if (!state) state = await loadIndex(library);
      const r = await updateIndex(library, state);
      state = r.state;
      return { docCount: state.index.documentCount, builtAt: state.builtAt, changed: r.changed, full: r.full, ms: now() - t };
    },
    /**
     * Search. args = { q, fromYear, toYear, place (text), sourceKinds, sourceIds (scope, null = whole library),
     * confirmedOnly, limit }. A place name is resolved to the places with that name and every place below them.
     */
    async query({ q, place = "", limit = 50, meaning: withMeaning = null, ...filters } = {}) {
      if (!state) await this.ensure();
      let placeIds = null;
      if (String(place).trim()) {
        // documents list their place AND its ancestors, so matching the named place also finds places below it
        // "Județul Dolj" also finds the county named "Dolj" (and "com. Săhăteni" the village)
        let named = await library.places.findByName(place);
        const core = placeNameCore(searchKey(place));
        if (!named.length && core && core !== searchKey(place)) named = await library.places.findByName(core);
        placeIds = new Set(named.filter((p) => !p.mergedInto).map((p) => p.id));
        if (!placeIds.size) return { hits: [], placeNotFound: true };
      }
      const t = now();
      const hits = runQuery(state.index, q, { filters: { ...filters, placeIds }, nameVariants: await library.nameVariants.list(), limit });
      if (!withMeaning || !meaning) return { hits, ms: now() - t };
      // search by meaning: after the word hits, passages close in meaning (none for a region already shown)
      await meaning.setNotes(withMeaning.notes ?? []);
      const scored = await meaning.search(q);
      const more = meaningHits(scored, { filters: { ...filters, placeIds }, storedOf, wordRegionIds: new Set(hits.map((h) => h.regionId)) });
      return { hits, meaningHits: more, meaning: meaning.status(), ms: now() - t };
    },
    /** Search by meaning: { available, ready, model?, passages?, embedded? }. */
    meaningStatus: () => ({ available: !!loadEmbedder, ready: !!meaning, preparing: !!preparing, ...(meaning?.status() ?? {}) }),
    /**
     * Load the model (downloaded once, after the researcher asked) and embed every passage not embedded yet.
     * onProgress({ stage: "model", loaded, total } | { stage: "passages", done, total }).
     */
    async meaningPrepare({ notes = [] } = {}, onProgress) {
      if (!loadEmbedder) throw new Error("search by meaning is not available here");
      if (preparing) return preparing;
      preparing = (async () => {
        embedder ??= await loadEmbedder({ onProgress: (p) => onProgress?.({ stage: "model", ...p }) });
        meaning ??= createMeaningIndex({ library, embedder });
        return meaning.sync({ notes, onProgress: (p) => onProgress?.({ stage: "passages", ...p }) });
      })();
      try { return await preparing; } finally { preparing = null; }
    },
    /** Meaning as a reason in Matches: [{ id, score, note }] for pairs whose record and notes agree in meaning. */
    async meaningCompare({ pairs = [] } = {}, onProgress) {
      if (!loadEmbedder) throw new Error("search by meaning is not available here");
      if (!pairs.length) return [];
      embedder ??= await loadEmbedder({ onProgress: (p) => onProgress?.({ stage: "model", ...p }) });
      return compareMeaning({ library, embedder, pairs });
    },
    /** Stop searching by meaning and forget the stored vectors (and, if it can, the downloaded model). */
    async meaningForget() {
      await preparing?.catch(() => {});
      await library.embeddings.clear();
      await embedder?.forget?.();
      embedder = null; meaning = null;
      return { forgotten: true };
    },
    /** The in-memory index (after ensure). */
    current: () => state,
    _set: (s) => { state = s; },
  };
}

/** Operations understood by the service (shared by the worker and the in-page fallback). */
export async function runOp(service, op, args = {}, { onProgress } = {}) {
  if (op === "ensure") return service.ensure();
  if (op === "rebuild") return service.rebuild();
  if (op === "update") return service.update ? service.update(args) : service.ensure();
  if (op === "query") return service.query(args);
  if (op === "meaningStatus") return service.meaningStatus();
  if (op === "meaningPrepare") return service.meaningPrepare(args, onProgress);
  if (op === "meaningForget") return service.meaningForget();
  if (op === "meaningCompare") return service.meaningCompare(args, onProgress);
  throw new Error(`unknown search operation: ${op}`);
}

