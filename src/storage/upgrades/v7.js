// Version 7 (semantic search, 2026-12-18): `evEmbeddings`, the vectors of search by meaning. Derived data only:
// each row is keyed by the model and the hash of a passage's text, so it can always be computed again (I7) and
// losing it never loses evidence.
export const v7 = {
  version: 7,
  up(db) {
    db.createObjectStore("evEmbeddings", { keyPath: "key" });
  },
};
