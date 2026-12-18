// The vectors of search by meaning (`evEmbeddings`, IndexedDB v7). Derived data only (I7): a row is keyed by
// `model|hash of the passage text`, holds the vector quantized to Int8 (`q`) with its scale (`s`), and can be
// deleted at any time and computed again.

const STORE = "evEmbeddings";
export const embeddingKey = (model, hash) => `${model}|${hash}`;

export function createEmbeddingStore(storage) {
  return {
    /** The rows for these keys that exist: Map key -> row. */
    async getMany(keys) {
      const out = new Map();
      if (!keys.length) return out;
      await storage.dbTransact([STORE], "readonly", async (o) => {
        const rows = await Promise.all(keys.map((k) => o.get(STORE, k)));
        rows.forEach((r) => { if (r) out.set(r.key, r); });
      });
      return out;
    },
    /** Store rows ({ key, model, hash, q, s }); derived data, so a plain put. */
    putMany: (rows) => (rows.length ? storage.dbTransact([STORE], "readwrite", (o) => Promise.all(rows.map((r) => o.put(STORE, r)))) : Promise.resolve()),
    count: () => storage.dbTransact([STORE], "readonly", (o) => o.count(STORE)),
    /** Delete every row whose key is not in `keep` (a Set). Returns how many were deleted. */
    async removeExcept(keep) {
      let n = 0;
      await storage.dbTransact([STORE], "readwrite", async (o) => {
        const rows = await o.getAll(STORE);
        const gone = rows.filter((r) => !keep.has(r.key));
        n = gone.length;
        await Promise.all(gone.map((r) => o.delete(STORE, r.key)));
      });
      return n;
    },
    /** Forget every vector. */
    clear() { return this.removeExcept(new Set()); },
  };
}
