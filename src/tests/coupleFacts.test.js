import { describe, it, expect, beforeEach } from "vitest";
import { createProject, createSource, normalizeProject } from "../models/project.js";
import { removePartners } from "../models/families.js";
import { updatePersonBasics } from "../models/personEdit.js";
import { coupleRef, coupleEvent, setCoupleFact, patchFact, removeFact, joinOffer, joinCoupleEvents, couplesToJoin, eventIsOfCouple } from "../models/coupleFacts.js";
import { attachToProject } from "../conclusions/factEvidence.js";
import { detachableIds, detachFromProject, factOfRef } from "../conclusions/attachedEvidence.js";
import { weakCitationFacts, setWeakChecked, checkedWeakUnverified } from "../conclusions/weakCitations.js";
import { deletePerson, deletionSummary } from "../conclusions/deletePerson.js";
import { applyRecordFact, undoRecordFact } from "../conclusions/recordFacts.js";
import { forCouple } from "../conclusions/personRecords.js";
import { convertLegacyFacts, dryRunLegacyConversion, applyFactEdit, confirmLegacyVerified } from "../conclusions/legacyFacts.js";
import { exportGedcom, parseGedcom, parseGedcomDate, mergeGedcomImport } from "../gedcom.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const ev = (o) => ({ id: "e1", type: "marriage", label: "Marries Elena Băltăceanu", year: 1875, note: "", verified: false, sourceId: null, assertionIds: [], preferredAssertionId: null, ...o });
const base = (ion = [], elena = []) => normalizeProject({ ...createProject("T"), people: [
  { id: "i", name: "Ion Hariton", sex: "M", birth: { year: 1850 }, spouseIds: ["l"], events: ion },
  { id: "l", name: "Elena Hariton (b. Băltăceanu)", sex: "F", birth: { year: 1856 }, spouseIds: ["i"], events: elena },
  { id: "c", name: "Gheorghe Hariton", sex: "M", birth: { year: 1878 }, fatherId: "i", motherId: "l" },
], families: undefined });
const of = (p, id) => p.people.find((x) => x.id === id);
const fid = (p) => p.families[0].id;
const FACT = { year: 1875, month: 10, day: 12, calendar: "julian", place: "Săhăteni", note: "in church", verified: true };
const married = () => { const p = base(); return setCoupleFact(p, fid(p), "marriage", FACT); };

describe("the couple's marriage (feature review, round 1)", () => {
  it("is stored once and shown on both timelines, each naming the other; opening the project again changes nothing", () => {
    const p = married();
    expect(p.families[0].marriage).toMatchObject(FACT);
    expect(of(p, "i").events).toEqual([expect.objectContaining({ ...FACT, label: "Marries Elena Băltăceanu", type: "marriage", familyId: fid(p), spouseId: "l" })]);
    expect(of(p, "l").events[0]).toMatchObject({ label: "Marries Ion Hariton", id: of(p, "i").events[0].id });
    expect(p.families[0].marriage).not.toHaveProperty("label");
    expect(normalizeProject(p)).toBe(p);
    const saved = clone(p);
    expect(normalizeProject(saved)).toBe(saved);
    // a renamed spouse is renamed in the event; without a year it leaves the timelines but stays with the couple
    expect(of(updatePersonBasics(p, "l", { name: "Ileana Hariton" }), "i").events[0].label).toBe("Marries Ileana Hariton");
    const undated = setCoupleFact(p, fid(p), "marriage", { ...FACT, year: null, month: undefined, day: undefined, calendar: undefined });
    expect(of(undated, "i").events).toEqual([]);
    expect(coupleEvent(undated, fid(p), "marriage", "l")).toMatchObject({ label: "Marries Ion Hariton", place: "Săhăteni" });
  });
  it("a change or a deletion from either side changes both; a spouse removed takes it along", () => {
    let p = married();
    const id = of(p, "l").events[0].id;
    expect(coupleRef(id)).toEqual({ familyId: fid(p), which: "marriage" });
    expect(coupleRef("e1")).toBe(null);
    p = patchFact(p, { personId: "l", kind: "event", factId: id }, (f) => ({ ...f, place: "Buzău" }));
    expect([of(p, "i").events[0].place, of(p, "l").events[0].place]).toEqual(["Buzău", "Buzău"]);
    p = setCoupleFact(p, fid(p), "divorce", { year: 1890 });
    expect(of(p, "i").events.map((e) => e.label)).toEqual(["Marries Elena Băltăceanu", "Divorces Elena Băltăceanu"]);
    const gone = removeFact(p, { personId: "i", arrayKey: "events", factId: id });
    expect(gone.families[0].marriage).toBe(null);
    expect(of(gone, "l").events.map((e) => e.type)).toEqual(["divorce"]);
    const apart = removePartners(p, "i", "l");
    expect(apart.families[0]).toMatchObject({ marriage: null, partner2Id: null });
    expect(apart.families[0]).not.toHaveProperty("divorce");
    expect([...of(apart, "i").events, ...of(apart, "l").events]).toEqual([]);
  });
  it("deleting a partner leaves it to the other as an ordinary event, with its evidence; undated it goes, and is said", () => {
    let p = married();
    const id = of(p, "i").events[0].id;
    p = attachToProject(p, { personId: "i", kind: "event", factId: id, assertionId: "a1" });
    const { project } = deletePerson(p, "l", { decidedBy: "user" });
    const [e] = of(project, "i").events;
    expect(e).toMatchObject({ ...FACT, label: "Marries Elena Băltăceanu", type: "marriage", assertionIds: ["a1"] });
    expect(e.familyId).toBeUndefined();
    expect(detachableIds(project, "i", "event", e.id)).toEqual(["a1"]);
    expect(project.families[0].marriage).toBe(null);
    expect(deletionSummary(p, "l").undatedCouple).toBe(0);
    const undated = setCoupleFact(p, fid(p), "marriage", { place: "Săhăteni" });
    expect(deletionSummary(undated, "l").undatedCouple).toBe(1);
    expect(of(deletePerson(undated, "l", { decidedBy: "user" }).project, "i").events).toEqual([]);
  });
  it("evidence attached from one partner is found and detached from the other", () => {
    let p = married();
    const id = of(p, "i").events[0].id;
    p = attachToProject(p, { personId: "i", kind: "event", factId: id, assertionId: "a1" });
    expect(p.conclusionEvidence.map((c) => c.conclusion.id)).toEqual([id]);
    expect(factOfRef(p, id)).toEqual({ personId: "i", kind: "event", factId: id });
    expect(factOfRef(p, "i#event:e1")).toEqual({ personId: "i", kind: "event", factId: "e1" });
    expect(detachableIds(p, "l", "event", id)).toEqual(["a1"]);
    p = detachFromProject(p, { personId: "l", kind: "event", factId: id, assertionIds: ["a1"] });
    expect(of(p, "i").events[0].assertionIds).toEqual([]);
  });
  it("on weak citations it is listed and counted once; the check marks it for both", () => {
    let p = base();
    p = setCoupleFact(p, fid(p), "marriage", { year: 1875, sourceId: "s", citations: [{ sourceId: "s", page: "invitation", text: "", quality: 1 }] });
    const list = weakCitationFacts(p);
    expect(list).toHaveLength(1);
    p = setWeakChecked(p, list[0], true);
    expect(p.families[0].marriage.weakChecked).toBe(true);
    expect(weakCitationFacts(p)).toEqual([]);
    expect(checkedWeakUnverified(p.people)).toBe(1);
  });
  it("a marriage record of two spouses goes on the couple, and Undo takes it off", () => {
    const p = base();
    const offer = { factKind: "event", label: "Marriage", kind: "marriage", year: 1875, date: { month: 10, day: 12, calendar: "julian" }, place: "Săhăteni", assertionIds: ["a1"] };
    const o = forCouple(offer, p, "l", "i");
    expect(o.familyId).toBe(fid(p));
    expect(forCouple(offer, p, "l", null)).toBe(offer);
    expect(forCouple(offer, base([ev()]), "l", "i").familyId).toBeUndefined();       // events wait to be joined first
    const { project, factId } = applyRecordFact(p, { personId: "l", recordId: "r1", offer: o });
    expect(project.families[0].marriage).toMatchObject({ year: 1875, month: 10, day: 12, place: "Săhăteni", fromRecordId: "r1", assertionIds: ["a1"] });
    expect(of(project, "i").events).toHaveLength(1);
    const back = undoRecordFact(project, { personId: "l", factKind: "event", factId, assertionIds: ["a1"] });
    expect(back.families[0].marriage).toBe(null);
    expect(back.conclusionEvidence).toEqual([]);
  });
});

describe("joining the events two timelines already have", () => {
  it("one marriage, with the citations and evidence of both once each; verified only when both were", () => {
    const c1 = { sourceId: "s1", page: "no. 7", text: "" }, c2 = { sourceId: "s2", page: "", text: "" };
    let p = base([ev({ verified: true, sourceId: "s1", citations: [c1], note: "in church" })], [ev({ id: "e2", label: "Marries Ion Hariton", verified: true, sourceId: "s1", citations: [c1, c2], note: "in church" })]);
    p = attachToProject(p, { personId: "i", kind: "event", factId: "e1", assertionId: "a1" });
    p = attachToProject(p, { personId: "l", kind: "event", factId: "e2", assertionId: "a1" });
    p = attachToProject(p, { personId: "l", kind: "event", factId: "e2", assertionId: "a2" });
    const before = clone(p);
    expect(couplesToJoin(p)).toBe(1);
    expect(joinOffer(p, fid(p)).items.map((i) => [i.who, i.date])).toEqual([["Ion Hariton", "1875"], ["Elena Hariton (b. Băltăceanu)", "1875"]]);
    const j = joinCoupleEvents(p, { familyId: fid(p) });
    expect(clone(p)).toEqual(before);
    expect(j.families[0].marriage).toMatchObject({ year: 1875, note: "in church", verified: true, sourceId: "s1", citations: [c1, c2], assertionIds: ["a1", "a2"] });
    expect(of(j, "i").events).toHaveLength(1);
    expect(of(j, "i").events[0].id).toBe(of(j, "l").events[0].id);
    expect(j.conclusionEvidence.map((c) => c.assertionId)).toEqual(["a1", "a2"]);
    expect(detachableIds(j, "i", "event", of(j, "i").events[0].id)).toEqual(["a1", "a2"]);
    expect(joinOffer(j, fid(j))).toBe(null);
    expect(couplesToJoin(j)).toBe(0);
  });
  it("different dates and places: the chosen ones are used, the others kept in the note; one unverified: not verified", () => {
    const p = base([ev({ verified: true, place: "Buzău" })], [ev({ id: "e2", label: "Marries Ion Hariton", year: 1876, place: "Săhăteni" })]);
    const j = joinCoupleEvents(p, { familyId: fid(p), dateKey: "l|e2", placeKey: "i|e1" });
    expect(j.families[0].marriage).toMatchObject({ year: 1876, place: "Buzău", note: "Also recorded: 1875; Săhăteni", verified: false });
    // only the ticked one is joined
    const one = joinCoupleEvents(p, { familyId: fid(p), keys: ["i|e1"] });
    expect(one.families[0].marriage.year).toBe(1875);
    expect(of(one, "l").events.filter((e) => !e.familyId).map((e) => e.id)).toEqual(["e2"]);
    expect(() => joinCoupleEvents(p, { familyId: fid(p), keys: [] })).toThrow(/nothing to join/);
  });
  it("only an event that can be this couple's is offered", () => {
    const two = { id: "i", name: "Ion Hariton", spouseIds: ["l", "m"] }, one = { ...two, spouseIds: ["l"] };
    const elena = { name: "Elena Hariton (b. Băltăceanu)" };
    const is = (label, who = two, o = {}) => eventIsOfCouple(ev({ label, ...o }), "marriage", who, elena);
    expect(is("Marries Elena Băltăceanu")).toBe(true);
    expect(is("Marries Elena Baltaceanu")).toBe(true);               // without diacritics
    expect(is("Marries Maria Dinu")).toBe(false);
    expect(is("Marriage")).toBe(false);                              // two spouses: whose?
    expect(is("Marriage", one)).toBe(true);
    expect(is("Marries Elena", one)).toBe(true);
    expect(is("Marries Maria Dinu", one)).toBe(false);               // somebody else, not in the tree
    expect(is("Elena Băltăceanu dies", one, { type: "death-note" })).toBe(false);
  });
  it("the sample project: both couples are offered, Ana's marriage to somebody not in the tree is not", () => {
    const p = normalizeProject(createProject("S", { people: clone(SAMPLE_PEOPLE) }));
    expect(couplesToJoin(p)).toBe(2);
    const labels = p.families.flatMap((f) => joinOffer(p, f.id)?.items.map((i) => i.fact.label) ?? []);
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.join()).not.toMatch(/Vasile/);
  });
  it("a file imported before: its marriage text is offered when no event shows it", () => {
    const p = base();
    const old = { ...p, families: [{ ...p.families[0], marriage: { date: "ABT 1875", placeText: "Săhăteni" } }] };
    expect(normalizeProject(old)).toBe(old);
    const offer = joinOffer(old, fid(p), "marriage", { parseDate: parseGedcomDate });
    expect(offer.items).toEqual([expect.objectContaining({ key: "file", who: "the imported file", place: "Săhăteni" })]);
    expect(joinCoupleEvents(old, { familyId: fid(p) }, { parseDate: parseGedcomDate }).families[0].marriage).toMatchObject({ year: 1875, qualifier: "about", place: "Săhăteni" });
    // with the events that import made, those are offered, not the text again
    const withEvents = { ...old, people: old.people.map((x) => (x.id === "i" ? { ...x, events: [ev({ qualifier: "about", place: "Săhăteni" })] } : x)) };
    expect(joinOffer(withEvents, fid(p), "marriage", { parseDate: parseGedcomDate }).items.map((i) => i.key)).toEqual(["i|e1"]);
  });
});

describe("legacy conversion of a couple's marriage", () => {
  let library, deps;
  beforeEach(() => { library = createEvidenceLibrary(freshStorage()); deps = { library, loadBlob: async () => null, saveBlob: async () => {} }; });
  it("one assertion for the couple, kept in step from either timeline", async () => {
    const p = married();
    expect(dryRunLegacyConversion(p).facts.event).toMatchObject({ total: 1, toConvert: 1 });
    let { project } = await convertLegacyFacts({ ...deps, project: p });
    expect(project.families[0].marriage.assertionIds).toHaveLength(1);
    expect(of(project, "l").events[0].preferredAssertionId).toBe(of(project, "i").events[0].preferredAssertionId);
    expect(dryRunLegacyConversion(project).facts.event).toMatchObject({ total: 1, toConvert: 0 });
    expect((await confirmLegacyVerified({ library, project })).confirmed).toBe(1);
    const before = of(project, "l").events[0];
    const same = await applyFactEdit({ library, kind: "event", personId: "l", before, after: before });
    expect(same.assertionIds).toHaveLength(1);                                       // from the other side: nothing new
    const patch = await applyFactEdit({ library, kind: "event", personId: "l", before, after: { ...before, note: "changed" } });
    expect(patch.assertionIds).toHaveLength(2);
    expect(patch.preferredAssertionId).not.toBe(before.preferredAssertionId);
  });
});

describe("GEDCOM: MARR and DIV on the family", () => {
  const src = createSource({ title: "Marriages 1875" });   // not marked Verified: written all the same
  const project = () => { let p = married(); p = setCoupleFact(p, fid(p), "marriage", { ...FACT, sourceId: src.id, citations: [{ sourceId: src.id, page: "no. 7", text: "", quality: 3 }] }); return setCoupleFact(p, fid(p), "divorce", { year: 1890, verified: true }); };
  it.each(["5.5.1", "7.0"])("%s: once on the family, no EVEN, and back onto the couple", (version) => {
    const p = project();
    const ged = exportGedcom(p.people, { families: p.families, sources: [src], version });
    expect(ged.match(/1 MARR/g)).toHaveLength(1);
    expect(ged).toMatch(/1 MARR\n2 DATE (@#DJULIAN@|JULIAN) 12 OCT 1875\n2 PLAC Săhăteni\n2 NOTE in church\n2 SOUR @S1@\n3 PAGE no\. 7\n3 QUAY 3\n1 DIV\n2 DATE 1890/);
    expect(ged).not.toMatch(/1 EVEN/);
    const back = parseGedcom(ged);
    expect(back.families[0]).toMatchObject({ marriage: { year: 1875, month: 10, day: 12, calendar: "julian", place: "Săhăteni", note: "in church", citations: [{ page: "no. 7", quality: 3 }] }, divorce: { year: 1890 } });
    expect(back.skipped).toMatchObject({ tags: {}, records: {}, undated: 0 });
    const r = mergeGedcomImport(createProject("N"), back).project;
    expect(r.people.filter((x) => x.events.length === 2)).toHaveLength(2);
    // again into the same project: nothing doubled
    expect(mergeGedcomImport(r, parseGedcom(ged))).toMatchObject({ addedPeople: 0, addedFamilies: 0, updatedFamilies: 0 });
  });
  it("unverified it stays home; undated it is MARR Y; without the families it still goes out as an event", () => {
    const p = married();
    const un = setCoupleFact(p, fid(p), "marriage", { ...FACT, verified: false });
    expect(exportGedcom(un.people, { families: un.families })).not.toMatch(/MARR|EVEN/);
    const y = setCoupleFact(p, fid(p), "marriage", { verified: true });
    expect(exportGedcom(y.people, { families: y.families })).toMatch(/1 MARR Y/);
    expect(parseGedcom(exportGedcom(y.people, { families: y.families })).families[0].marriage.year).toBe(null);
    expect(exportGedcom(p.people).match(/1 EVEN Marries/g)).toHaveLength(2);
  });
  it("a record that agrees is cited on the marriage, not written as a second one", () => {
    const p = married();
    const r = (over) => ({ recordId: "r1", kind: "marriage", event: null, years: [1875, 1875], place: "", linkedPersonIds: ["i", "l"], citation: { sourceId: "L", page: "f. 3", text: "Ion, groom", recordId: "r1" }, ...over });
    const go = (evidence) => exportGedcom(p.people, { families: p.families, evidence: { sources: [{ id: "L", title: "Reg" }], factCitations: {}, ...evidence } });
    const one = go({ linkedRecords: { i: [r()], l: [r()] } });
    expect(one.match(/1 MARR/g)).toHaveLength(1);
    expect(one.match(/3 PAGE f\. 3/g)).toHaveLength(1);
    const other = go({ linkedRecords: { i: [r({ years: [1880, 1880] })], l: [] } });
    expect(other.match(/1 MARR/g)).toHaveLength(2);
    // already behind the fact: cited once
    const behind = go({ factCitations: { [`${fid(p)}#marriage`]: [r().citation] }, linkedRecords: { i: [r()], l: [r()] } });
    expect([behind.match(/1 MARR/g).length, behind.match(/3 PAGE f\. 3/g).length]).toEqual([1, 1]);
  });
  it("a second MARR in a file is kept in the note", () => {
    const ged = "0 HEAD\n0 @I1@ INDI\n1 NAME Ion /H/\n0 @I2@ INDI\n1 NAME Elena /B/\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 DATE 1875\n1 MARR\n2 TYPE religious\n2 DATE 14 OCT 1875\n2 PLAC Buzău\n0 TRLR";
    const { families: [f], skipped } = parseGedcom(ged);
    expect(f.marriage).toMatchObject({ year: 1875, note: "Also recorded: religious, 14 OCT 1875, Buzău" });
    expect(skipped.tags).toEqual({});
  });
});
