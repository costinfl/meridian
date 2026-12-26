import { describe, it, expect } from "vitest";
import { freshStorage } from "./evidenceHelpers.js";
import { resolveFixture } from "./resolveHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { createEvent, createProject, createSource, normalizeProject } from "../models/project.js";
import { citedBy, citingFacts, referenceOf, repointSource } from "../models/sources.js";
import { filterRows, filesToCompare, likelyPairs, notTheSame, sourceOfWork, sourceRows, usedWorks } from "../conclusions/sourceList.js";
import { differing, putWords, saveWork, takeOver, wordsOfSource, worksOf } from "../conclusions/sourceWords.js";
import { canUndo, cannotJoin, joinRows, undoJoin } from "../conclusions/joinSources.js";
import { linkProjectSourceToLibrary } from "../conclusions/linkLegacySource.js";
import { addLink, decideLink } from "../conclusions/personaLinks.js";
import { evidenceSeedsOf } from "../conclusions/evidenceSeeds.js";

const library = () => { const storage = freshStorage(); return { storage, lib: createEvidenceLibrary(storage) }; };
const names = async (lib) => new Map((await lib.repositories.list()).map((r) => [r.id, r.name]));
const rowsOf = async (lib, project) => sourceRows(project, await lib.searchIndex.snapshot({ includeWithdrawn: true }), await names(lib));
const projectOf = (sources, more = {}) => normalizeProject({ ...createProject("T"), people: [{ id: "a", name: "A", birth: { year: 1850 } }], families: [], sources, ...more });
const tick = () => new Promise((r) => setTimeout(r, 3));

describe("one list of sources", () => {
  it("each work once; this project's through an accepted record or an attached value; the rest with the switch", async () => {
    const fx = await resolveFixture(), { library: lib, personas } = fx;
    const other = await lib.sources.create({ title: "Another family's register" });
    let p = projectOf([createSource({ id: "s", title: "Letters" }), createSource({ id: "o", title: "Mine", librarySourceId: other.id })], { people: fx.people, families: fx.families });
    let rows = await rowsOf(lib, p);
    expect(rows.map((r) => [r.words.title, r.mine])).toEqual([["Letters", true], ["Mine", true], ["Registre Craiova", false]]);
    expect(filterRows(rows).map((r) => r.key)).toEqual(["s", "o"]);
    expect(filterRows(rows, { all: true })).toHaveLength(3);
    const r = addLink(p, { personId: "t3", personaId: personas["b1850.child"].id });
    expect(usedWorks(r.project, await lib.searchIndex.snapshot()).size).toBe(0);   // a candidate is no use yet
    p = decideLink(r.project, r.link.id, "accepted", { decidedBy: "user" }).project;
    rows = await rowsOf(lib, p);
    expect(rows.find((x) => x.work?.id === fx.src.id)).toMatchObject({ source: null, mine: true, records: 1 });
    // without the evidence layer: the project's own
    expect(sourceRows(p).map((x) => x.key)).toEqual(["s", "o"]);
  });
  it("search reads title, archive, reference and file names without accents; filters", () => {
    const p = projectOf([createSource({ id: "x", title: "Registru botezați", repository: "Arhivele Buzău", callNumber: { fond: "12", inventory: "", file: "45" }, fileName: "sahateni.jpg", blobKey: "k", kind: "parish-register", verified: true }), createSource({ id: "y", title: "Letters" })]);
    p.people[0].birth.sourceId = "y";
    const rows = sourceRows(p), found = (o) => filterRows(rows, o).map((r) => r.key);
    expect(found({ text: "botezati buzau" })).toEqual(["x"]); expect(found({ text: "file 45" })).toEqual(["x"]); expect(found({ text: "sahateni" })).toEqual(["x"]); expect(found({ text: "nothing" })).toEqual([]);
    expect([found({ kind: "parish-register" }), found({ show: "verified" }), found({ show: "uncited" }), found({ show: "files" })]).toEqual([["x"], ["x"], ["x"], ["x"]]);
    expect(referenceOf({ fond: "12", file: "45" })).toBe("fond 12, file 45");
  });
  it("likely pairs: the same title or file, unless something says otherwise; told apart once, not asked again", async () => {
    const { lib } = library();
    const w = await lib.sources.create({ title: "Registru Botezati", dateText: "1850" }); await lib.sources.create({ title: "Unused" }); await lib.sources.create({ title: "Unused" });
    const p = projectOf([createSource({ id: "a1", title: "Registru botezați" }), createSource({ id: "b1", title: "Census", date: "1838" }), createSource({ id: "b2", title: "Census", date: "1845" }),
      createSource({ id: "c1", title: "One", blobKey: "f1", fileName: "scan.jpg" }), createSource({ id: "c2", title: "Two", blobKey: "f2", fileName: "SCAN.jpg" })]);
    const rows = await rowsOf(lib, p), pairs = (o, q = p) => likelyPairs(rows, q, o).map(({ a, b, why }) => [a.key, b.key, why]);
    expect(pairs()).toEqual([["a1", w.id, "title"]]);
    expect(pairs({ all: true })).toHaveLength(2);   // the unused two only when all works are shown
    expect(filesToCompare(rows).map((x) => x.slice(2))).toEqual([["f1", "f2"]]);
    expect(pairs({ sameFile: () => true })).toContainEqual(["c1", "c2", "file"]);
    const [pair] = likelyPairs(rows, p), after = notTheSame(p, pair.a, pair.b);
    expect(pairs({}, after)).toEqual([]);
    expect(likelyPairs(await rowsOf(lib, { ...after, sources: [...after.sources, sourceOfWork(rows.find((r) => r.key === w.id), createSource)] }), after)).toEqual([]);   // also once the work is a source of the project
  });
  it("nearly the same title is a weaker sign: a typo, a missing word, another order; numbers, volumes and kinds tell apart", () => {
    const near = (a, b, more = {}, project = {}) => { const p = projectOf([createSource({ id: "a1", title: a }), createSource({ id: "b1", title: b, ...more })], project); return likelyPairs(sourceRows(p), p).map((x) => x.why).join(); };
    for (const [a, b] of [["Registru botezați Săhăteni", "Regsitru botezati Sahateni"], ["Register of baptisms, Buzău", "Register baptisms Buzău"], ["Family letters", "Letters, family"], ["Land rolls 1864", "Landrolls 1864"], ["Newspapers", "Newspaper"]]) expect([a, near(a, b)]).toEqual([a, "near"]);
    for (const [a, b] of [["Census 1838", "Census 1839"], ["Census 1838", "Census"], ["Register volume II", "Register volume III"], ["Register A", "Register B"], ["Register", "Parish register"], ["Baptisms, Buzău", "Marriages, Buzău"], ["Ion", "Ioan"]]) expect([a, near(a, b)]).toEqual([a, ""]);
    expect(near("Family letters", "Familly letters", { date: "1880" })).toBe("near");
    expect(projectOf([]) && near("Family letters", "Familly letters", {}, { notSameSources: [["b1", "a1"]] })).toBe("");
    const p = projectOf([createSource({ id: "a1", title: "Census rolls", kind: "census" }), createSource({ id: "b1", title: "Census roll", kind: "book" })]); expect(likelyPairs(sourceRows(p), p)).toEqual([]);
    // the certain pair first: a row is asked about once at a time
    const q = projectOf([createSource({ id: "a1", title: "Familly letters" }), createSource({ id: "b1", title: "Family letters" }), createSource({ id: "c1", title: "family letters" })]); expect(likelyPairs(sourceRows(q), q).map((x) => [x.a.key, x.b.key, x.why])).toEqual([["c1", "b1", "title"]]);
  });
  it("what cites a source, a marriage once; every kind of reference moves to another source", () => {
    const p = projectOf([createSource({ id: "s1" }), createSource({ id: "s2" })], {
      people: [{ id: "a", name: "A", birth: { year: 1850, sourceId: "s1" }, portrait: { sourceId: "s1", x: 0.5, y: 0.5, r: 0.5 }, media: [{ id: "m", year: 1860, sourceId: "s1" }], events: [{ ...createEvent({ year: 1870, label: "Moves" }), citations: [{ sourceId: "s2", page: "1" }, { sourceId: "s1", page: "2" }] }] }, { id: "b", name: "B" }],
      families: [{ id: "f", partner1Id: "a", partner2Id: "b", children: [], marriage: { year: 1880, sourceId: "s1" } }], eras: [{ id: "e", start: 1, end: 2, sourceId: "s1" }], research: { questions: [], searches: [{ id: "q", sourceId: "s1", personIds: ["a"] }] } });
    expect(citingFacts(p, "s1").map((f) => f.label)).toEqual(["Birth", "Moves", "Marriage"]); expect(citedBy(p, "s1")).toBe(3);
    const q = repointSource(p, "s1", "s2");
    expect(JSON.stringify({ ...q, sources: [] })).not.toContain('"s1"'); expect(q.sources).toBe(p.sources); expect(citedBy(q, "s2")).toBe(3);
  });
});

describe("the words both sides share", () => {
  it("saved to both, and taken over by another project; an empty field takes nothing away", async () => {
    const { lib } = library(), w = await lib.sources.create({ title: "Regster" });
    let one = projectOf([createSource({ id: "s", title: "Regster", librarySourceId: w.id })]), two = projectOf([createSource({ id: "z", title: "Regster", librarySourceId: w.id, citation: "Mine only", description: "my note" })]);
    one = takeOver(one, await worksOf(lib, one)).project; two = takeOver(two, await worksOf(lib, two)).project;
    expect(two.sources[0]).toMatchObject({ kind: "other", workAt: w.updatedAt, citation: "Mine only" });
    expect(takeOver(two, await worksOf(lib, two)).project).toBe(two);   // nothing to do, nothing changed
    await tick();
    const words = { ...wordsOfSource(one.sources[0]), title: "Register", repository: "Archives Buzău", callNumber: { fond: "12", inventory: "3", file: "" }, date: "1850" };
    const saved = await saveWork(lib, w, words); one = { ...one, sources: [{ ...putWords(one.sources[0], words), workAt: saved.updatedAt }] };
    expect(saved).toMatchObject({ title: "Register", callNumber: { fond: "12", inventory: "3", file: "" }, dateRange: { from: "1850", to: "1850" } });
    const got = takeOver(two, await worksOf(lib, two));
    expect(got.project.sources[0]).toMatchObject({ title: "Register", repository: "Archives Buzău", date: "1850", citation: "Mine only", description: "my note", workAt: saved.updatedAt });
    expect(got.differ.size).toBe(0); expect(takeOver(one, await worksOf(lib, one)).project).toBe(one);
  });
  it("worded apart without a common past, or in a bundle from another device: asked about, never overwritten", async () => {
    const { lib } = library(), w = await lib.sources.create({ title: "Library title" });
    for (const workAt of [undefined, null, "2099-01-01T00:00:00.000Z"]) {
      const p = projectOf([createSource({ id: "s", title: "Project title", librarySourceId: w.id, workAt })]), r = takeOver(p, await worksOf(lib, p));
      expect(r.project).toBe(p); expect(r.differ.get("s")).toEqual([{ field: "title", label: "Title", mine: "Project title", theirs: "Library title" }]);
    }
  });
  it("kind and reference go into the library with a source, and a file added later becomes a copy", async () => {
    const { lib } = library(), blob = new Blob(["x"]);
    const s = createSource({ id: "s", title: "R", kind: "census", callNumber: { fond: "1", inventory: "", file: "" } });
    let r = await linkProjectSourceToLibrary({ library: lib, loadBlob: async () => blob, project: projectOf([s]), sourceId: "s" });
    expect(await lib.sources.get(r.librarySourceId)).toMatchObject({ kind: "census", callNumber: { fond: "1" } }); expect(r.copyId).toBeNull();
    r = await linkProjectSourceToLibrary({ library: lib, loadBlob: async () => blob, project: { ...r.project, sources: [{ ...r.project.sources[0], blobKey: "k", fileName: "a.jpg" }] }, sourceId: "s" });
    expect((await lib.copies.get(r.copyId)).sourceId).toBe(r.librarySourceId);
  });
});

describe("joining", () => {
  const blobs = { f1: new Blob(["one"]), f2: new Blob(["two"]) }, loadBlob = async (k) => blobs[k] ?? null;
  const plainly = (p) => JSON.parse(JSON.stringify(p));
  it("a source of the project with a work: linked, the words chosen on both, undone exactly", async () => {
    const { lib } = library(), w = await lib.sources.create({ title: "register", citation: "C" });
    const p = projectOf([createSource({ id: "s", title: "Register", description: "note" })]), rows = await rowsOf(lib, p), [a, b] = [rows.find((r) => r.source), rows.find((r) => !r.source)];
    const { project, done } = await joinRows({ library: lib, loadBlob, project: p, a, b, words: { ...a.words, citation: "C" } });
    expect(project.sources).toHaveLength(1); expect(project.sources[0]).toMatchObject({ id: "s", librarySourceId: w.id, title: "Register", citation: "C", description: "note" });
    expect(await lib.sources.get(w.id)).toMatchObject({ title: "Register", citation: "C" });
    expect(await rowsOf(lib, project)).toHaveLength(1);
    expect(plainly(await undoJoin({ library: lib, project, done }))).toEqual(plainly(p)); expect(await lib.sources.get(w.id)).toMatchObject({ title: "register" });
  });
  it("two sources of the project: citations, notes, people and a file go to the kept one, without the library too", async () => {
    const p = projectOf([createSource({ id: "s1", title: "Letters", description: "one", linkedPersonIds: ["a"] }), createSource({ id: "s2", title: "Letters", type: "image", description: "two", text: "said", verified: true, blobKey: "f1", fileName: "l.jpg", linkedPersonIds: ["b"] })]);
    p.people[0].birth = { year: 1850, sourceId: "s2", citations: [{ sourceId: "s2", page: "4", text: "" }] };
    const [a, b] = sourceRows(p), { project, done } = await joinRows({ library: null, loadBlob, project: p, a, b, words: a.words });
    expect(project.sources).toEqual([expect.objectContaining({ id: "s1", type: "image", blobKey: "f1", fileName: "l.jpg", description: "one; two", text: "said", verified: true, linkedPersonIds: ["a", "b"] })]);
    expect(project.people[0].birth).toMatchObject({ sourceId: "s1", citations: [{ sourceId: "s1", page: "4" }] });
    expect(canUndo(project, done)).toBe(true); expect(canUndo({ ...project, updatedAt: "later" }, done)).toBe(true); expect(canUndo({ ...project, eras: [1] }, done)).toBe(false);
    expect(await undoJoin({ library: null, project, done })).toBe(p);
    // two files, and nowhere to keep the second
    const q = projectOf([createSource({ id: "s1", title: "L", blobKey: "f1" }), createSource({ id: "s2", title: "L", blobKey: "f2" })]), two = sourceRows(q);
    expect(cannotJoin(...two, null)).toMatch(/evidence layer/); await expect(joinRows({ library: null, project: q, a: two[0], b: two[1], words: two[0].words })).rejects.toThrow(/evidence layer/);
  });
  it("two files are both kept under one work; one that cannot be read, or belongs elsewhere, stops it before anything changes", async () => {
    const { lib } = library(), src = (id, k) => createSource({ id, title: "L", type: "image", blobKey: k, fileName: `${k}.jpg` });
    const p = projectOf([src("s1", "f1"), src("s2", "f2")]), [a, b] = await rowsOf(lib, p);
    const { project } = await joinRows({ library: lib, loadBlob, project: p, a, b, words: a.words });
    expect((await rowsOf(lib, project))[0].files.map((f) => f.name).sort()).toEqual(["f1.jpg", "f2.jpg"]);
    const q = projectOf([src("s1", "f1"), src("s3", "gone")]), rows = sourceRows(q), n = (await lib.sources.list()).length;
    await expect(joinRows({ library: lib, loadBlob, project: q, a: rows[0], b: rows[1], words: rows[0].words })).rejects.toThrow(/could not be read/);
    const z = projectOf([src("s1", "f1"), src("s2", "f2")]), zr = sourceRows(z);
    await expect(joinRows({ library: lib, loadBlob, project: z, a: zr[0], b: zr[1], words: zr[0].words })).rejects.toThrow(/belongs to another source/);
    expect(await lib.sources.list()).toHaveLength(n);
  });
  it("two works: files and parts move, old references still find it, evidence unchanged, another project follows, a bundle carries it", async () => {
    const fx = await resolveFixture(), { library: lib, src } = fx;
    const kept = await lib.sources.create({ title: "Registre Craiova", parentSourceId: src.id }), child = await lib.sources.create({ title: "Volume 2", parentSourceId: src.id });
    const p = projectOf([createSource({ id: "s", title: "Registre Craiova", librarySourceId: kept.id })]), q = projectOf([createSource({ id: "o", title: "Registre Craiova", librarySourceId: src.id })]);
    const before = await lib.searchIndex.snapshot(), rows = await rowsOf(lib, p), a = rows.find((r) => r.source), b = rows.find((r) => r.work.id === src.id);
    const { project, done } = await joinRows({ library: lib, loadBlob, project: p, a, b, words: a.words });
    expect((await lib.sources.list()).map((x) => x.id).sort()).toEqual([kept.id, child.id].sort());
    expect((await lib.sources.get(src.id)).id).toBe(kept.id); expect((await lib.copies.get(fx.copy.id)).sourceId).toBe(kept.id);
    expect([(await lib.sources.get(kept.id)).parentSourceId, (await lib.sources.get(child.id)).parentSourceId]).toEqual([null, kept.id]);
    const after = await lib.searchIndex.snapshot();
    for (const k of ["records", "personas", "assertions", "regions", "pages", "decisions"]) expect(after[k]).toEqual(before[k]);
    expect(takeOver(q, await worksOf(lib, q)).project.sources[0].librarySourceId).toBe(kept.id);
    expect((await rowsOf(lib, q)).filter((r) => r.source)).toMatchObject([{ work: { id: kept.id } }]);
    // the other project's bundle, made before it was opened again
    const data = await lib.bundle.collect(evidenceSeedsOf(q)); expect(data.sources.map((x) => x.id).sort()).toEqual([kept.id, src.id].sort());
    const there = library().lib; await there.bundle.merge(data); expect((await there.sources.get(src.id)).id).toBe(kept.id);
    await expect(lib.sources.join(src.id, kept.id)).rejects.toThrow(/one work already/);
    await undoJoin({ library: lib, project, done });
    expect((await lib.copies.get(fx.copy.id)).sourceId).toBe(src.id); expect((await lib.sources.get(kept.id)).parentSourceId).toBe(src.id); expect(await lib.sources.list()).toHaveLength(3);
  });
  it("words left for the user to settle are still theirs after Undo", async () => {
    const { lib } = library(), w = await lib.sources.create({ title: "Library", url: "u" }), p = projectOf([createSource({ id: "s", title: "Mine", librarySourceId: w.id, workAt: "2099-01-01" }), createSource({ id: "t", title: "Mine" })]);
    const rows = await rowsOf(lib, p); await tick();
    const { project, done } = await joinRows({ library: lib, loadBlob, project: p, a: rows[0], b: rows[1], words: rows[0].words }), back = await undoJoin({ library: lib, project, done });
    expect(takeOver(back, await worksOf(lib, back)).differ.get("s")).toMatchObject([{ mine: "Mine", theirs: "Library" }]);
    expect(differing(rows[0].words, rows[1].words)).toEqual([]);
  });
});
