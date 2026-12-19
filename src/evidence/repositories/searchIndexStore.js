import { withoutWithdrawn } from "../withdrawal.js";

// The serialised search index (`evSearchIndex`, IndexedDB v6) and the reads the indexer needs.
// Derived data only (I7): the row can be replaced or deleted at any time and rebuilt from the other stores.

const STORE = "evSearchIndex";
const SNAPSHOT_STORES = ["evSources", "evCopies", "evPages", "evRegions", "evTextLayers", "evRecords", "evPersonas", "evAssertions", "evAssertionDecisions", "evNameVariants"];
const KEYS = ["sources", "copies", "pages", "regions", "textLayers", "records", "personas", "assertions", "decisions", "nameVariants"];

// The last snapshot read, per storage (large-library performance, 2026-12-19): every view of the library reads it, and
// at thousands of records the read takes a second or more. It is kept while nothing was written: the storage's write
// count is unchanged (every write in this page, and the writes other tabs and workers announce, see IndexedDBAdapter).
// Not kept inside workers, whose reads follow a change made in the page. (Counting the rows instead costs a walk over
// every key in Chrome: a quarter of a second at 60,000 values.)
const kept = new WeakMap(), reading = new WeakMap();   // the kept read, and a read under way
const keeps = () => typeof window !== "undefined" && typeof document !== "undefined";
// each caller gets its own arrays (the rows are shared, and never changed by readers), with a hidden token that is the
// same for every copy of one read: what is worked out from a snapshot can be kept per token (snapshotTokenOf)
const TOKEN = Symbol.for("meridian.snapshotToken");
const copyOf = (snap, token) => {
  const out = Object.fromEntries(Object.entries(snap).map(([k, v]) => [k, Array.isArray(v) ? v.slice() : v]));
  if (token) Object.defineProperty(out, TOKEN, { value: token, enumerable: false });
  return out;
};
/** The token of a kept snapshot (the same object for every copy of one read), or null. */
export const snapshotTokenOf = (snapshot) => snapshot?.[TOKEN] ?? null;

export function createSearchIndexStore(storage) {
  return {
    get: (id = "main") => storage.dbGet(STORE, id).then((r) => r ?? null),
    /** Replace the stored index (derived data, so a plain put is fine). */
    put: (row) => storage.dbPut(STORE, { id: "main", ...row }),
    /** Forget the stored index (it is rebuilt on the next search). */
    remove: (id = "main") => storage.dbTransact([STORE], "readwrite", (o) => o.delete(STORE, id)),
    /**
     * Everything the indexer reads, in one read transaction: { sources, copies, pages, regions, textLayers, records,
     * personas, assertions, decisions, nameVariants }. Withdrawn records (and what is about them) are left out, unless
     * `includeWithdrawn` (withdraw a record, 2026-12-17).
     */
    async snapshot({ includeWithdrawn = false } = {}) {
      const writes = keeps() ? storage.writeCount?.() ?? null : null;
      const last = writes != null ? kept.get(storage) : null;
      let out = last && last.writes === writes ? last : null;
      if (!out) {
        // views opened together share one read (opening Evidence asks for it twice at once)
        const flying = writes != null ? reading.get(storage) : null;
        if (flying && flying.writes === writes) out = await flying.promise;
        else {
          const promise = storage.dbTransact(SNAPSHOT_STORES, "readonly", async (o) => {
            const rows = await Promise.all(SNAPSHOT_STORES.map((s) => o.getAll(s)));
            return { all: Object.fromEntries(KEYS.map((k, i) => [k, rows[i]])), writes, tokens: { all: {}, current: {} } };
          });
          if (writes != null) reading.set(storage, { writes, promise });
          try { out = await promise; } finally { if (reading.get(storage)?.promise === promise) reading.delete(storage); }
        }
      }
      if (writes != null && out !== last) kept.set(storage, out);
      if (!includeWithdrawn) out.current ??= withoutWithdrawn(out.all);
      return copyOf(includeWithdrawn ? out.all : out.current, writes != null ? out.tokens[includeWithdrawn ? "all" : "current"] : null);
    },
  };
}
