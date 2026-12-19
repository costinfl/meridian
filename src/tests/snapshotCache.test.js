import { describe, it, expect } from "vitest";
import { searchLibrary } from "./searchHelpers.js";
import { IndexedDBAdapter } from "../storage/adapters/IndexedDBAdapter.js";
import { createEvidenceLibrary, markWithdrawn } from "../evidence/index.js";

// Large-library performance (2026-12-19): the library snapshot is kept while nothing was written, so every view does
// not read the whole library again. It must never be stale.
const strip = (x) => JSON.parse(JSON.stringify(x));

describe("the kept library snapshot", () => {
  it("is the same as a fresh read, and each caller gets its own arrays", async () => {
    const { library } = await searchLibrary();
    const a = await library.searchIndex.snapshot();
    a.records.length = 0;                                   // a caller changing its copy
    const b = await library.searchIndex.snapshot();
    expect(b.records.length).toBeGreaterThan(0);
    const fresh = createEvidenceLibrary(new IndexedDBAdapter());   // another connection: no snapshot kept yet
    expect(strip(b)).toEqual(strip(await fresh.searchIndex.snapshot()));
  });

  it("two views asking at once share one read", async () => {
    const { storage } = await searchLibrary();
    const reads = [];
    const counting = Object.create(storage);
    counting.dbTransact = (stores, mode, fn) => { if (stores.includes("evRecords")) reads.push(mode); return storage.dbTransact(stores, mode, fn); };
    const library = createEvidenceLibrary(counting);
    const [a, b] = await Promise.all([library.searchIndex.snapshot(), library.searchIndex.snapshot({ includeWithdrawn: true })]);
    expect(reads).toEqual(["readonly"]);
    expect(strip(a.records)).toEqual(strip(b.records));
    a.records.length = 0;
    expect(b.records.length).toBeGreaterThan(0);
  });

  it("is read again after a write here", async () => {
    const { library, record } = await searchLibrary();
    const before = await library.searchIndex.snapshot();
    await library.assertions.confirmAssertion(record.assertions[0].id, { decidedBy: "me" });
    const after = await library.searchIndex.snapshot();
    expect(after.decisions.length).toBe(before.decisions.length + 1);
    // a change in place (a page turned) has the same counts: the write count catches it
    const page = before.pages[0];
    await library.pages.updatePage(page.id, { rotation: 90 });
    expect((await library.searchIndex.snapshot()).pages.find((p) => p.id === page.id).rotation).toBe(90);
  });

  it("is read again when another tab or a worker says it wrote", async () => {
    const { library } = await searchLibrary();
    await library.searchIndex.snapshot();
    // a write this page's adapters do not see: straight into the database, then announced as another tab does
    await new Promise((resolve, reject) => {
      const open = indexedDB.open("meridian-v1");
      open.onsuccess = () => { const tx = open.result.transaction("evNameVariants", "readwrite"); tx.objectStore("evNameVariants").add({ id: "nv-elsewhere", canonical: "Gheorghe", variant: "Georgie", kind: "given", key: "georgie", canonicalKey: "gheorghe" }); tx.oncomplete = () => { open.result.close(); resolve(); }; tx.onerror = reject; };
      open.onerror = reject;
    });
    expect((await library.searchIndex.snapshot()).nameVariants.some((v) => v.id === "nv-elsewhere")).toBe(false);   // not announced yet
    const other = new BroadcastChannel("meridian-db-writes");
    other.postMessage(1); other.close();
    await new Promise((r) => setTimeout(r, 20));
    expect((await library.searchIndex.snapshot()).nameVariants.some((v) => v.id === "nv-elsewhere")).toBe(true);
  });

  it("keeps withdrawn records out, and in on request, after a withdrawal", async () => {
    const { library, record } = await searchLibrary();
    expect((await library.searchIndex.snapshot()).records.map((r) => r.id)).toContain(record.record.id);
    await markWithdrawn({ library, recordId: record.record.id });
    expect((await library.searchIndex.snapshot()).records.map((r) => r.id)).not.toContain(record.record.id);
    expect((await library.searchIndex.snapshot({ includeWithdrawn: true })).records.map((r) => r.id)).toContain(record.record.id);
  });
});
