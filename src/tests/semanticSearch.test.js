import { describe, it, expect } from "vitest";
import { searchLibrary } from "./searchHelpers.js";
import { fakeEmbedder, passageCalls } from "./semanticHelpers.js";
import { chunkText, hashText, libraryPassages, projectPassages } from "../search/passages.js";
import { createMeaningIndex, quantize, meaningHits, MEANING_MIN, MEANING_BAND } from "../search/semantic.js";
import { createSearchService } from "../search/service.js";

async function withCholera(fx) {
  const { library } = fx;
  const p3 = await library.pages.addPage({ copyId: fx.copies.c1.id, pageIndex: 1, label: "f. 24", width: 1000, height: 1400 });
  const layer = await library.textLayers.add({ regionId: p3.wholePageRegion.id, runId: fx.runs.ocr.id, originalText: "Ion Popa a murit de holeră în luna august", confidence: 0.9 });
  return { ...fx, p3, layer };
}

describe("passages (semantic search)", () => {
  it("cuts text on lines into passages of about N words, each starting with the last words of the one before", () => {
    expect(chunkText("a b c d e\nf g h\ni j k l m n o p", { words: 5, overlap: 2 })).toEqual(["a b c d e", "d e f g h", "g h i j k l m", "l m n o p"]);
    expect(chunkText("  \n ")).toEqual([]);
    expect(hashText("x")).toMatch(/^[0-9a-f]{16}$/);
    expect(hashText("x")).not.toBe(hashText("y"));
  });

  it("the library gives page text, one sentence per record and its sources; a superseded transcription is not read", async () => {
    const fx = await withCholera(await searchLibrary());
    const ps = libraryPassages(await fx.library.searchIndex.snapshot());
    const texts = ps.filter((p) => p.kind === "text").map((p) => p.text);
    expect(texts).toContain("Ion Popa a murit de holeră în luna august");
    const record = ps.find((p) => p.kind === "record");
    expect(record.text).toMatch(/^Death/);
    expect(record.text).toMatch(/Loti/);
    expect(fx.record.regionIds ?? [record.regionId]).toContain(record.regionId);
    expect(ps.filter((p) => p.kind === "source").map((p) => p.sourceTitle).sort()).toEqual(["Registrul de botezuri, Săhăteni", "Registrul stării civile, Craiova, decese 1866"]);
    await fx.library.textLayers.add({ regionId: fx.p3.wholePageRegion.id, runId: fx.runs.ocr.id, originalText: "Ion Popa a murit de tifos", supersedesId: fx.layer.id });
    const after = libraryPassages(await fx.library.searchIndex.snapshot()).filter((p) => p.regionId === fx.p3.wholePageRegion.id).map((p) => p.text);
    expect(after).toEqual(["Ion Popa a murit de tifos"]);
  });

  it("the project gives its notes (not bare labels), with what to open", () => {
    const project = {
      people: [{ id: "i1", name: "Ion Popa", birth: { id: "b1", year: 1850, note: "" }, events: [{ id: "e1", year: 1866, label: "Death", note: "died of cholera, says the priest" }, { id: "e2", year: 1870, label: "Moves" }], periods: [], groups: [] }],
      annotations: [{ id: "a1", laneKey: "p:i1", start: 1914, title: "Gap", note: "war years unverified" }],
      eras: [], sources: [{ id: "s1", title: "Family letter", description: "about the fire of 1871" }],
      proofNotes: [{ id: "pn1", subjects: [{ kind: "fact", id: "e1" }], text: "two records disagree on the cause" }],
    };
    const ps = projectPassages(project);
    expect(ps.map((p) => p.noteKind)).toEqual(["event", "annotation", "proof", "source"]);
    expect(ps[0]).toMatchObject({ kind: "note", year: 1866, label: "Ion Popa · Death", open: { kind: "event", personId: "i1", itemId: "e1" } });
    expect(ps[0].text).toBe("Ion Popa: Death. died of cholera, says the priest");
    expect(ps[2].open).toEqual({ kind: "person", personId: "i1", ref: "i1#event:e1" });   // a conclusion opens its fact on the person's page
    expect(ps[3].open).toEqual({ kind: "source", sourceId: "s1" });
  });
});

describe("vectors (semantic search)", () => {
  it("quantized vectors keep the dot product", () => {
    const v = [0.6, -0.8, 0];
    const { q, s } = quantize(v);
    expect(q).toBeInstanceOf(Int8Array);
    expect(q[0] * s * 0.6 + q[1] * s * -0.8).toBeCloseTo(1, 2);
  });

  it("only texts never seen are embedded; a new index reuses stored vectors; incremental equals full (I7); unused vectors are cleaned up", async () => {
    const fx = await withCholera(await searchLibrary());
    const e1 = fakeEmbedder();
    const a = createMeaningIndex({ library: fx.library, embedder: e1 });
    const first = await a.sync();
    expect(first.embedded).toBe(first.passages);
    expect(passageCalls(e1)).toBe(first.passages);
    expect((await a.sync()).newlyEmbedded).toBe(0);

    await fx.library.textLayers.add({ regionId: fx.p3.wholePageRegion.id, runId: fx.runs.ocr.id, originalText: "doi gemeni botezați", supersedesId: fx.layer.id });
    const before = passageCalls(e1);
    expect((await a.sync()).newlyEmbedded).toBe(1);
    expect(passageCalls(e1) - before).toBe(1);

    const e2 = fakeEmbedder();
    const b = createMeaningIndex({ library: fx.library, embedder: e2 });
    await b.sync();
    expect(passageCalls(e2)).toBe(0);                      // every vector was stored
    const ids = async (ix, q) => (await ix.search(q)).map((x) => [x.passage.id, x.score.toFixed(5)]);
    for (const q of ["twins", "died of cholera", "Hariton"]) expect(await ids(a, q)).toEqual(await ids(b, q));
    expect((await a.search("twins"))[0].passage.text).toBe("doi gemeni botezați");
    for (const q of ["twins", "died of cholera", "Hariton Ştefan Săhăteni"]) {
      const found = await a.search(q);
      expect(found.every((x) => x.score >= MEANING_MIN && x.score >= found[0].score - MEANING_BAND)).toBe(true);   // the floor and the band
    }

    const stored = await fx.library.embeddings.count();
    expect(await a.cleanup()).toBe(1);                      // the superseded "murit de holeră" text
    expect(await fx.library.embeddings.count()).toBe(stored - 1);
  });
});

describe("blended search (semantic search)", () => {
  const notesOf = (project) => projectPassages(project);
  const project = { people: [{ id: "i1", name: "Ion Popa", events: [{ id: "e1", year: 1866, label: "Death", note: "cholera in the village" }] }] };

  it("word hits stay first and unchanged; meaning hits follow, one per region, none for a region already found by words", async () => {
    const fx = await withCholera(await searchLibrary());
    const service = createSearchService(fx.library, { loadEmbedder: async () => fakeEmbedder() });
    await service.ensure();
    const plain = await service.query({ q: "murit" });
    expect(plain.meaningHits).toBeUndefined();               // not prepared: exactly today's search
    expect(service.meaningStatus()).toMatchObject({ available: true, ready: false });
    const progress = [];
    await service.meaningPrepare({ notes: notesOf(project) }, (p) => progress.push(p.stage));
    expect(progress).toContain("passages");
    expect(service.meaningStatus().ready).toBe(true);

    const r = await service.query({ q: "died of cholera", meaning: { notes: notesOf(project) } });
    expect(r.hits).toEqual([]);
    expect(r.meaningHits.map((h) => h.passageKind).sort()).toEqual(["note", "text"]);
    expect(r.meaningHits.find((h) => h.passageKind === "text")).toMatchObject({ meaning: true, regionId: fx.p3.wholePageRegion.id, sourceTitle: "Registrul de botezuri, Săhăteni", pageIndex: 1 });
    expect(r.meaningHits[0].score).toBeGreaterThanOrEqual(MEANING_MIN);
    expect(r.meaningHits.find((h) => h.passageKind === "note").open).toEqual({ kind: "event", personId: "i1", itemId: "e1" });

    const both = await service.query({ q: "murit holera", meaning: { notes: [] } });
    expect(both.hits.map((h) => h.regionId)).toEqual([fx.p3.wholePageRegion.id]);
    expect(both.meaningHits.some((h) => h.regionId === fx.p3.wholePageRegion.id)).toBe(false);
  });

  it("filters apply to meaning hits: source kinds and years; notes are left out under a library filter", async () => {
    const fx = await withCholera(await searchLibrary());
    const service = createSearchService(fx.library, { loadEmbedder: async () => fakeEmbedder() });
    await service.meaningPrepare({ notes: notesOf(project) });
    const kinds = (r) => r.meaningHits.map((h) => h.passageKind);
    expect(kinds(await service.query({ q: "died of cholera", sourceKinds: ["civil-register"], meaning: { notes: notesOf(project) } }))).not.toContain("note");
    expect(kinds(await service.query({ q: "died of cholera", sourceKinds: ["civil-register"], meaning: { notes: notesOf(project) } }))).not.toContain("text");
    expect(kinds(await service.query({ q: "died of cholera", fromYear: 1900, toYear: 1910, onlyDated: true, meaning: { notes: notesOf(project) } }))).toEqual([]);
    expect(kinds(await service.query({ q: "died of cholera", fromYear: 1860, toYear: 1870, meaning: { notes: notesOf(project) } })).sort()).toEqual(["note", "text"]);
  });

  it("meaningHits keeps the best passage per item, at most `limit`", () => {
    const p = (id, extra) => ({ passage: { id, kind: "note", text: id, open: { kind: "event", itemId: extra } }, score: 0.5 });
    const hits = meaningHits([p("n1", "e1"), p("n2", "e1"), p("n3", "e2"), p("n4", "e3")], { storedOf: () => null, limit: 2 });
    expect(hits.map((h) => h.id)).toEqual(["n1", "n3"]);
  });

  it("forgetting clears the vectors and the model", async () => {
    const fx = await withCholera(await searchLibrary());
    const emb = fakeEmbedder();
    const service = createSearchService(fx.library, { loadEmbedder: async () => emb });
    await service.meaningPrepare();
    expect(await fx.library.embeddings.count()).toBeGreaterThan(0);
    await service.meaningForget();
    expect(await fx.library.embeddings.count()).toBe(0);
    expect(emb.calls.some((c) => c.kind === "forget")).toBe(true);
    expect(service.meaningStatus().ready).toBe(false);
  });
});
