import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { readGedcomFile, dedupeSources } from "../gedcomImport.js";
import { importGedcomMedia } from "../gedcomMedia.js";

// PR #54 review (b), 2026-12-19: a GEDZIP's images go into the evidence library as documents, and each citation that
// shows one points to its page.

/** A library-backed storage with in-memory blobs (fake-indexeddb cannot hold real Blobs). */
async function makeStore() {
  const adapter = freshStorage(); await adapter._open();
  const blobs = new Map();
  const store = { blobs, saveBlob: async (k, b) => { blobs.set(k, b); }, loadBlob: async (k) => blobs.get(k) ?? null };
  for (const m of ["dbTransact", "dbGet", "dbPut", "dbAdd", "dbGetAll", "dbGetAllByIndex", "dbGetByIndex", "dbCount", "dbDelete"]) if (adapter[m]) store[m] = (...a) => adapter[m](...a);
  store.library = createEvidenceLibrary(store);
  return store;
}

const GED = `0 HEAD
1 GEDC
2 VERS 7.0
0 @I1@ INDI
1 NAME Ion /Hariton/
1 BIRT
2 DATE 2 MAY 1850
2 SOUR @S1@
3 PAGE f. 12v
3 OBJE @O1@
1 BAPM
2 DATE 4 MAY 1850
2 SOUR @S1@
3 PAGE f. 12v
3 OBJE @O1@
2 SOUR @S2@
3 PAGE p. 4
3 OBJE
4 FILE media/letter.png
5 FORM image/png
0 @S1@ SOUR
1 TITL Registre Săhăteni
1 REPO @R1@
0 @S2@ SOUR
1 TITL Letters
0 @R1@ REPO
1 NAME Arhivele Naționale Buzău
0 @O1@ OBJE
1 FILE media/register.jpg
2 FORM image/jpeg
1 TITL Register, f. 12v
0 TRLR`;

async function gdz(files) {
  const zip = new JSZip();
  zip.file("gedcom.ged", GED);
  for (const [p, b] of Object.entries(files)) zip.file(p, b);
  const f = new Blob([await zip.generateAsync({ type: "uint8array" })]); f.name = "tree.gdz";
  return f;
}
const imageSize = async () => ({ width: 800, height: 600 });

async function importInto(store, files, existing = []) {
  const read = await readGedcomFile(await gdz(files));
  const { parsed } = dedupeSources(read, existing);
  const r = await importGedcomMedia({ library: store.library, storage: store, parsed, sources: [...existing, ...parsed.sources], media: read.media, imageSize });
  return { parsed, r };
}

describe("a GEDZIP's images into the evidence library", () => {
  it("each image becomes a document under its citing source, with a page; each citation points to it", async () => {
    const store = await makeStore();
    const { parsed, r } = await importInto(store, { "media/register.jpg": new Uint8Array([1, 2, 3]), "media/letter.png": new Uint8Array([4, 5]), "media/notes.xyz": new Uint8Array([6]), "media/extra.jpg": new Uint8Array([7]) });
    expect(r).toMatchObject({ added: 3, known: 0, notRead: 1, cited: 3 });
    const copies = await store.dbGetAll("evCopies");
    expect(copies).toHaveLength(3);
    const byName = Object.fromEntries(copies.map((c) => [c.fileName, c]));
    // the project sources are linked to the library, and the documents are filed under them
    const s1 = parsed.sources.find((s) => s.title === "Registre Săhăteni"), s2 = parsed.sources.find((s) => s.title === "Letters");
    const lib1 = r.sourcePatches.get(s1.id).librarySourceId, lib2 = r.sourcePatches.get(s2.id).librarySourceId;
    expect(byName["register.jpg"]).toMatchObject({ sourceId: lib1, mimeType: "image/jpeg", pageCount: 1, storage: { mode: "blob" } });
    expect(byName["letter.png"].sourceId).toBe(lib2);
    expect(byName["extra.jpg"].sourceId).toBeNull();                       // no citation shows it: the Inbox
    expect((await store.library.sources.get(lib1)).title).toBe("Registre Săhăteni");
    expect(store.blobs.get(byName["register.jpg"].storage.blobKey)).toBeInstanceOf(Blob);
    const [page] = await store.library.pages.listPages(byName["register.jpg"].id);
    expect(page).toMatchObject({ pageIndex: 0, width: 800, height: 600 });
    // the birth and the baptism both show the register; the baptism's second citation shows the letter
    const ion = parsed.people[0];
    expect(ion.birth.citations[0]).toEqual({ sourceId: s1.id, page: "f. 12v", text: "", copyId: byName["register.jpg"].id, pageId: page.id });
    expect(ion.events[0].citations[0]).toMatchObject({ copyId: byName["register.jpg"].id, pageId: page.id });
    expect(ion.events[0].citations[1]).toMatchObject({ sourceId: s2.id, page: "p. 4", copyId: byName["letter.png"].id });
    for (const c of [...ion.birth.citations, ...ion.events[0].citations]) expect(c.mediaFiles).toBeUndefined();
  });

  it("importing the same file again adds nothing: the documents are known, the citations point to them", async () => {
    const store = await makeStore();
    const files = { "media/register.jpg": new Uint8Array([1, 2, 3]), "media/letter.png": new Uint8Array([4, 5]) };
    const first = await importInto(store, files);
    const linked = first.parsed.sources.map((s) => ({ ...s, ...first.r.sourcePatches.get(s.id) }));
    const again = await importInto(store, files, linked);
    expect(again.r).toMatchObject({ added: 0, known: 2, cited: 3 });
    expect(again.parsed.sources).toEqual([]);                             // the same sources: reused
    expect(again.r.sourcePatches.size).toBe(0);                           // nothing new to link
    expect(await store.dbGetAll("evCopies")).toHaveLength(2);
    expect(await store.dbGetAll("evPages")).toHaveLength(2);
    expect(again.parsed.people[0].birth.citations[0].copyId).toBe(first.parsed.people[0].birth.citations[0].copyId);
  });

  it("a TIFF is added without a page (its pages are made when it is read in Documents)", async () => {
    const store = await makeStore();
    const read = await readGedcomFile(await gdz({}));
    read.people[0].birth.citations[0].mediaFiles = ["media/scan.tif"];
    const r = await importGedcomMedia({ library: store.library, storage: store, parsed: read, sources: read.sources, media: [{ path: "media/scan.tif", bytes: new Uint8Array([9]) }], imageSize });
    expect(r).toMatchObject({ added: 1, cited: 1 });
    expect(read.people[0].birth.citations[0].copyId).toBeTruthy();
    expect(read.people[0].birth.citations[0].pageId).toBeUndefined();
  });
});
