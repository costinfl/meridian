import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { frameIn, squareOf, setPortrait, removePortrait, portraitOf, livingPortraits, withoutLivingPortraits } from "../models/portrait.js";
import { removeSource } from "../models/sources.js";
import { factsInOrder, sourcesOfPerson } from "../models/personFacts.js";
import { createProject, createSource, normalizeProject } from "../models/project.js";
import { setCoupleFact } from "../models/coupleFacts.js";
import { exportProjectZip, importProjectBundle } from "../share.js";

const pic = (id, extra = {}) => ({ ...createSource({ title: `Photo ${id}`, type: "image", blobKey: `blob_${id}`, fileName: `${id}.jpg`, mimeType: "image/jpeg" }), id, ...extra });
const person = (id, name, extra = {}) => ({ id, name, sex: "U", birth: {}, death: {}, events: [], periods: [], groups: [], media: [], spouseIds: [], ...extra });
const frame = { x: 0.5, y: 0.4, r: 0.2 };
const old = { birth: { year: 1850 }, death: { year: 1920 } }, young = { birth: { year: new Date().getFullYear() - 30 } };
const make = (people, sources, extra = {}) => normalizeProject(createProject("P", { people, sources, ...extra }));

describe("the frame of a portrait", () => {
  it("stays inside the picture, whatever is asked", () => {
    expect(frameIn({ x: 0, y: 2, r: 0.25 }, 400, 200)).toEqual({ x: 0.125, y: 0.75, r: 0.25 });
    expect(frameIn({ x: 0.1, y: 0.1, r: 9 }, 200, 200)).toEqual({ x: 0.5, y: 0.5, r: 0.5 });
    expect(frameIn({ x: NaN, r: 0 }, 100, 100).r).toBe(0.04);
    expect(squareOf({ x: 0.5, y: 0.5, r: 0.25 }, 400, 200)).toEqual({ left: 150, top: 50, side: 100 });
  });
});

describe("a person's portrait", () => {
  it("is set from a picture of Sources, and removed without touching the source", () => {
    const p = make([person("a", "Ana")], [pic("s1"), createSource({ title: "Letter", type: "text" })]);
    const set = setPortrait(p, "a", { sourceId: "s1", ...frame });
    expect(portraitOf(set.sources, set.people[0])).toEqual({ source: set.sources[0], frame });
    expect(() => setPortrait(p, "a", { sourceId: p.sources[1].id, ...frame })).toThrow(/no picture/);
    const gone = removePortrait(set, "a");
    expect("portrait" in gone.people[0]).toBe(false);
    expect(gone.sources).toBe(set.sources);
  });
  it("goes when its source is removed; a missing file shows initials", () => {
    const p = make([person("a", "Ana", { portrait: { sourceId: "s1", ...frame } })], [pic("s1")]);
    expect("portrait" in removeSource(p, "s1").people[0]).toBe(false);
    expect(portraitOf([pic("s1", { fileMissing: true })], p.people[0])).toBeNull();
  });
});

const storageWith = (...ids) => { const blobs = new Map(ids.map((i) => [`blob_${i}`, new Blob([`picture ${i}`], { type: "image/jpeg" })])); return { blobs, saveBlob: async (k, b) => { blobs.set(k, b); }, loadBlob: async (k) => blobs.get(k) ?? null }; };
const files = async (blob) => Object.keys((await JSZip.loadAsync(blob)).files).filter((f) => f.startsWith("media/") && f !== "media/");

describe("sharing portraits of living people", () => {
  const at = (sourceId) => ({ portrait: { sourceId, ...frame } });
  it("a full bundle carries every portrait, there and back", async () => {
    const p = make([person("a", "Ana", { ...young, ...at("s1") }), person("b", "Ion", { ...old, ...at("s2") })], [pic("s1"), pic("s2")]);
    const zip = await exportProjectZip(p, storageWith("s1", "s2")), there = storageWith();
    expect((await files(zip)).length).toBe(2);
    const { project } = await importProjectBundle(zip, there);
    expect(project.people.map((x) => x.portrait)).toEqual(p.people.map((x) => x.portrait));
    expect(there.blobs.size).toBe(2);
    expect(portraitOf(project.sources, project.people[0])).not.toBeNull();
  });
  it("left out: the living person's portrait and its file; the dead person's stay, and the project does not change", async () => {
    const p = make([person("a", "Ana", { ...young, ...at("s1") }), person("b", "Ion", { ...old, ...at("s2") })], [pic("s1"), pic("s2")]), before = JSON.stringify(p);
    expect(livingPortraits(p).map((x) => x.id)).toEqual(["a"]);
    const plan = withoutLivingPortraits(p);
    expect([plan.removed.map((s) => s.id), plan.kept]).toEqual([["s1"], []]);
    const zip = await exportProjectZip(plan.project, storageWith("s1", "s2"));
    expect(await files(zip)).toEqual(["media/blob_s2-s2.jpg"]);
    expect(await (await JSZip.loadAsync(zip)).file("project.json").async("string")).not.toContain("blob_s1");
    const { project } = await importProjectBundle(zip, storageWith());
    expect(project.people[0].portrait).toBeUndefined();
    expect(project.people[1].portrait).toEqual(p.people[1].portrait);
    expect(project.sources[0]).toMatchObject({ title: "Photo s1", fileMissing: true });
    expect(JSON.stringify(p)).toBe(before);
  });
  it("a picture with another use stays in the file, and says why", () => {
    const why = (people, sources, extra, opts) => withoutLivingPortraits(make(people, sources, extra), opts).kept.map((k) => k.why);
    const ana = person("a", "Ana", { ...young, ...at("s1") });
    expect(why([{ ...ana, birth: { ...young.birth, sourceId: "s1" } }], [pic("s1")])).toEqual(["a fact cites it"]);
    expect(why([ana, person("b", "Ion", { ...old, ...at("s1") })], [pic("s1")])).toEqual(["it is also the portrait of Ion"]);
    expect(why([{ ...ana, media: [{ id: "m", year: 2000, sourceId: "s1" }] }], [pic("s1")])).toEqual(["it is used on the timeline"]);
    expect(why([ana], [pic("s1")], {}, { evidenceKeys: ["blob_s1"] })).toEqual(["evidence in the bundle rests on it"]);
    expect(why([ana], [pic("s1"), pic("s2", { blobKey: "blob_s1" })])).toEqual(["another source has the same file"]);
    expect(why([ana, person("c", "Dan", { ...young, ...at("s1") })], [pic("s1")])).toEqual([]);   // two living people in one photo
  });
});

describe("the facts of a person in order", () => {
  it("by date, a couple's marriage once, a death known by its year after that year's events, undated last", () => {
    let p = make([
      person("a", "Ana", { birth: { year: 1850, month: 3, day: 2 }, death: { year: 1920 }, events: [{ id: "e1", year: 1920, month: 5, label: "Moved" }, { id: "e2", year: null, label: "Baptised" }], periods: [{ id: "p1", start: 1880, end: 1890, label: "Teacher" }] }),
      person("b", "Ion", { spouseIds: ["a"] }), person("c", "Dan", { spouseIds: ["a"] })], []);
    const fam = (o) => p.families.find((f) => [f.partner1Id, f.partner2Id].includes(o)).id;
    p = setCoupleFact(p, fam("b"), "marriage", { year: 1870, place: "Buzău" });
    p = setCoupleFact(p, fam("c"), "marriage", { place: "Ploiești" });   // no year: not on the timeline, but on the page
    const facts = factsInOrder(p, "a");
    expect(facts.map((f) => f.label)).toEqual(["Birth", expect.stringMatching(/Ion/), "Teacher", "Moved", "Death", "Baptised", expect.stringMatching(/Dan/)]);
    expect(facts.slice(-2).every((f) => f.undated && f.when === "")).toBe(true);
    expect(facts[2].when).toBe("1880 – 1890");
    expect(factsInOrder(p, "nobody")).toEqual([]);
  });
  it("a birth of which nothing is known is not a fact; a place alone is", () => {
    expect(factsInOrder(make([person("a", "Ana")], []), "a")).toEqual([]);
    expect(factsInOrder(make([person("a", "Ana", { birth: { place: "Buzău" } })], []), "a").map((f) => f.kind)).toEqual(["birth"]);
  });
  it("each source once, with the facts that cite it and what else it is", () => {
    const p = make([person("a", "Ana", { birth: { year: 1850, sourceId: "s1" }, death: { year: 1920, citations: [{ sourceId: "s1", page: "4", text: "" }] }, portrait: { sourceId: "s2", ...frame } })], [pic("s1"), pic("s2", { linkedPersonIds: ["a"] }), pic("s3")]);
    expect(sourcesOfPerson(p, "a").map((s) => [s.source.id, s.cited, s.uses])).toEqual([["s1", ["Birth", "Death"], []], ["s2", [], ["portrait", "linked"]]]);
  });
});
