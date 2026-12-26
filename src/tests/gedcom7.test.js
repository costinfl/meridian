import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { parseGedcom, parseGedcomDate, gedcomTree, exportGedcom, legacyImportId, WEAK_CHECKED_NOTE } from "../gedcom.js";
import { gedcomText, readGedcomFile, isGedcomZip, dedupeSources, leftOutLine, missingMediaCount, mediaPath } from "../gedcomImport.js";
import { createSource, citationsOf } from "../models/project.js";

// GEDCOM 7.0 import (2026-12-19): one reader for 5.5.1 and 7.0; the tree and its citations; a summary of the rest.
const OTHER = fs.readFileSync(path.join(__dirname, "fixtures", "gedcom", "other-program-7.ged"), "utf8");
const named = (r, name) => r.people.find((p) => p.name === name);
const file = (bytes, name) => { const b = new Blob([bytes]); b.name = name; return b; };

describe("reading a 7.0 file as another program writes it", () => {
  const r = parseGedcom(OTHER);
  it("version, people (the first name, or GIVN and SURN), sex, Julian birth with its place", () => {
    expect(r.version).toBe("7.0");
    expect(r.people.map((p) => p.name).sort()).toEqual(["Elena Hariton", "Gheorghe Hariton", "Ion Hariton"]);
    const ion = named(r, "Ion Hariton");
    expect(ion.sex).toBe("M");
    expect(ion.birth).toMatchObject({ year: 1850, month: 5, day: 2, calendar: "julian", place: "Săhăteni, Buzău" });
    expect(named(r, "Elena Hariton").death).toMatchObject({ year: 1900, qualifier: "between", yearTo: 1905 });
  });
  it("every citation is kept, with where and what it says; the first gives the fact its source (PR #54 review, a)", () => {
    const ion = named(r, "Ion Hariton");
    const s1 = r.sources.find((s) => s.title === "Registre Săhăteni"), s2 = r.sources.find((s) => s.title === "Second register");
    expect(ion.birth.sourceId).toBe(s1.id);
    expect(ion.birth.citations).toEqual([
      { sourceId: s1.id, page: "f. 12v", text: "Ion: născut la 2 mai 1850" },
      { sourceId: s2.id, page: "p. 4", text: "" },
    ]);
  });
  it("the source's repository from its REPO record, and the call number as its reference", () => {
    const s1 = r.sources.find((s) => s.title === "Registre Săhăteni");
    expect(s1.repository).toBe("Arhivele Naționale Buzău");
    expect(s1.description).toBe("Reference: Fond 12, dosar 3");
  });
  it("standard events with a date become timeline events; one without a date is counted", () => {
    const ion = named(r, "Ion Hariton");
    expect(ion.events.map((e) => [e.label, e.type, e.year, e.qualifier ?? null])).toEqual([["Baptism", "birth", 1850, "about"], ["Census", "note", 1900, null], ["Marries Elena Hariton", "marriage", 1875, null]]);
    expect(ion.events[0].place).toBe("Săhăteni");
    expect(r.skipped.undated).toBe(1);                      // BURI without a date
    expect(ion.periods[0]).toMatchObject({ label: "Fierar", start: 1880, end: 1890, startMonth: 3, startDay: 1 });
  });
  it("a shared note (SNOTE) is read where it is pointed to", () => {
    expect(named(r, "Ion Hariton").groups.map((g) => [g.label, g.start, g.end])).toEqual([["Village smith", 1880, 1890]]);
  });
  it("families: partners, children (@VOID@ left out), the marriage in its calendar", () => {
    expect(r.families).toHaveLength(1);
    const [f] = r.families;
    expect([f.partner1Id, f.partner2Id].map(legacyImportId)).toEqual(["imp_I1", "imp_I2"]);   // xref + a hash of the file
    expect(f.children.map((c) => legacyImportId(c.personId))).toEqual(["imp_I3"]);
    expect(f.marriage).toMatchObject({ year: 1875, month: 10, day: 12, calendar: "julian", place: "Săhăteni" });
    expect(f.divorce).toMatchObject({ year: null, place: "" });   // DIV without a date: it happened
  });
  it("what is not read is counted, and said in one line", () => {
    expect(r.skipped.records).toEqual({ SUBM: 1 });          // the OBJE record is Ion's picture: read
    expect(r.skipped.tags).toMatchObject({ _UID: 1, NOTE: 1 });
    expect(r.skipped.tags.DIV).toBeUndefined();              // read onto the couple
    expect(r.skipped.tags.OBJE).toBeUndefined();
    expect(r.skipped.tags.FAMS).toBeUndefined();            // relationships are read from FAM
    expect(r.skipped.tags.GIVN).toBeUndefined();
    expect(r.skipped.tags.SOUR).toBeUndefined();            // the second citation is read
    expect(r.skipped.tags.PLAC).toBeUndefined();            // the undated burial's place: counted once, as the event
    const line = leftOutLine(r.skipped);
    expect(line).toMatch(/^Left out: \d+ tags not read \(/);
    expect(line).toMatch(/_UID/);
    expect(line).toMatch(/1 SUBM record, 1 event without a date\.$/);
    expect(leftOutLine({ ...r.skipped, missingMedia: missingMediaCount(r) })).toMatch(/1 event without a date, 1 picture named in the file but not in it\.$/);   // Ion's photo.jpg: a .ged alone
    expect(leftOutLine({ tags: {}, records: {}, undated: 0, media: 0 })).toBe("");
  });
});

describe("the 7.0 syntax", () => {
  it("dates: JULIAN / GREGORIAN, FROM … TO (its start), and the 5.5.1 forms as before", () => {
    expect(parseGedcomDate("JULIAN 2 MAY 1850")).toMatchObject({ year: 1850, month: 5, day: 2, calendar: "julian" });
    expect(parseGedcomDate("GREGORIAN MAR 1850")).toMatchObject({ year: 1850, month: 3, calendar: "gregorian" });
    expect(parseGedcomDate("ABT JULIAN 1850")).toMatchObject({ year: 1850, qualifier: "about" });
    expect(parseGedcomDate("FROM 1850 TO 1855")).toEqual({ year: 1850 });                  // a span: its start (F4)
    expect(parseGedcomDate("FROM JULIAN 2 MAY 1850 TO 1855")).toMatchObject({ year: 1850, month: 5, day: 2, calendar: "julian" });
    expect(parseGedcomDate("TO 1850")).toEqual({ year: 1850 });
    expect(parseGedcomDate("@#DJULIAN@ 2 MAY 1850")).toMatchObject({ year: 1850, month: 5, day: 2, calendar: "julian" });
    expect(parseGedcomDate("BET 1850 AND 1855")).toMatchObject({ qualifier: "between", yearTo: 1855 });
    expect(parseGedcomDate("1850")).toEqual({ year: 1850 });
  });
  it("lines: CONT joins with a new line, CONC (5.5.1) continues, @@ stands for @, a byte-order mark is skipped", () => {
    const [rec] = gedcomTree("\uFEFF0 @N1@ NOTE first\n1 CONC  part\n1 CONT @@second\n1 CONT\n0 TRLR");
    expect(rec).toMatchObject({ xref: "N1", tag: "NOTE", value: "first part\n@second\n" });
  });
  it("a 5.5.1 file is read as before, with its source citations kept", () => {
    const r = parseGedcom("0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n1 NAME Ana /Popa/\n1 EVEN Moved\n2 TYPE note\n2 DATE 1901\n2 SOUR @S1@\n3 PAGE p. 7\n3 DATA\n4 TEXT moved to Buzău\n5 CONC  in spring\n0 @S1@ SOUR\n1 TITL Letters\n1 PUBL Family archive\n0 TRLR");
    expect(r.version).toBe("5.5.1");
    const [e] = r.people[0].events;
    expect(e).toMatchObject({ label: "Moved", type: "note", year: 1901, citations: [{ sourceId: r.sources[0].id, page: "p. 7", text: "moved to Buzău in spring" }] });
    expect(r.sources[0]).toMatchObject({ title: "Letters", repository: "Family archive" });
    expect(e.sourceId).toBe(r.sources[0].id);
  });
});

describe("a family's marriage, a citation's quality, the pictures of people and families (PR #56 review)", () => {
  const GED = `0 HEAD
1 GEDC
2 VERS 7.0
0 @I1@ INDI
1 NAME Ion /Hariton/
1 SEX M
1 OBJE
2 FILE ./media/ion%20portrait.jpg
3 FORM image/jpeg
0 @I2@ INDI
1 NAME Elena /Hariton/
1 SEX F
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 12 OCT 1875
2 PLAC Săhăteni
2 SOUR @S1@
3 PAGE no. 7
3 QUAY 3
3 OBJE @O1@
2 SOUR @S2@
3 PAGE the invitation
3 QUAY 1
1 OBJE @O2@
0 @S1@ SOUR
1 TITL Marriages 1875
0 @S2@ SOUR
1 TITL Family papers
0 @O1@ OBJE
1 FILE media/marriage.jpg
2 FORM image/jpeg
0 @O2@ OBJE
1 FILE media/wedding.jpg
2 FORM image/jpeg
2 TITL Wedding photograph
0 TRLR`;
  const r = parseGedcom(GED);
  const [s1, s2] = r.sources;
  it("the marriage keeps every citation, with its quality, and is a Marriage event of each partner", () => {
    const [f] = r.families;
    const cites = [{ sourceId: s1.id, page: "no. 7", text: "", quality: 3, mediaFiles: ["media/marriage.jpg"] }, { sourceId: s2.id, page: "the invitation", text: "", quality: 1 }];
    expect(f.marriage).toMatchObject({ year: 1875, month: 10, day: 12, place: "Săhăteni", sourceId: s1.id, citations: cites, verified: false });
    const ion = named(r, "Ion Hariton"), elena = named(r, "Elena Hariton");
    expect(ion.events).toHaveLength(1);
    expect(ion.events[0]).toMatchObject({ label: "Marries Elena Hariton", type: "marriage", year: 1875, month: 10, day: 12, place: "Săhăteni", sourceId: s1.id, citations: cites });
    expect(elena.events[0]).toMatchObject({ label: "Marries Ion Hariton", type: "marriage", year: 1875 });
    expect(r.skipped).toMatchObject({ tags: {}, records: {} });
  });
  it("a person's and a family's own pictures, with whose they are", () => {
    expect(r.ownMedia).toEqual([{ path: "./media/ion%20portrait.jpg", label: "Ion Hariton", personId: r.people[0].id }, { path: "media/wedding.jpg", label: "Wedding photograph" }]);
    expect(mediaPath("./media/ion%20portrait.jpg")).toBe("media/ion portrait.jpg");
    expect(mediaPath("media\\a.jpg")).toBe("media/a.jpg");
    expect(missingMediaCount(r)).toBe(3);
    expect(missingMediaCount({ ...r, media: [{ path: "media/ion portrait.jpg" }, { path: "media/marriage.jpg" }] })).toBe(1);
  });
  it("the quality is written back (QUAY) and an untrusted value is not read", () => {
    const back = parseGedcom(exportGedcom(r.people, { families: r.families.map((f) => ({ ...f, marriage: { ...f.marriage, verified: true } })), sources: r.sources.map((s) => ({ ...s, verified: true })), version: "7.0" }));
    expect(named(back, "Ion Hariton").events[0].citations.map((c) => c.quality)).toEqual([3, 1]);
    expect(parseGedcom(GED.replace("3 QUAY 3", "3 QUAY high")).families[0].marriage.citations[0].quality).toBeUndefined();
  });
  it("a weak fact checked with no better source keeps the mark through export and import (a NOTE on its first citation)", () => {
    const papers = { ...createSource({ title: "Family papers" }), verified: true };
    const fact = (over) => ({ id: "e1", label: "Marries Elena", type: "marriage", year: 1875, verified: true, sourceId: papers.id, citations: [{ sourceId: papers.id, page: "the invitation", text: "", quality: 1 }, { sourceId: papers.id, page: "a message", text: "", quality: 0 }], ...over });
    const people = [{ id: "p1", name: "Ion Hariton", sex: "M", birth: {}, death: {}, periods: [], groups: [], spouseIds: [], events: [fact({ weakChecked: true }), fact({ id: "e2", year: 1876 })] }];
    for (const version of ["5.5.1", "7.0"]) {
      const ged = exportGedcom(people, { sources: [papers], version });
      expect(ged.split(WEAK_CHECKED_NOTE)).toHaveLength(2);                           // once, for the checked fact
      expect(ged).toMatch(new RegExp(`3 PAGE the invitation\\n3 QUAY 1\\n3 NOTE ${WEAK_CHECKED_NOTE}\\n`));
      const back = parseGedcom(ged);
      expect(back.people[0].events.map((e) => !!e.weakChecked)).toEqual([true, false]);
      expect(back.skipped.tags.NOTE).toBeUndefined();
    }
  });
  it("a checked weak fact is exported even when it and its sources are unverified; an unchecked one is not", () => {
    const papers = createSource({ title: "Family papers" });                 // not verified
    const weak = (over) => ({ label: "Marries Elena", type: "marriage", year: 1875, sourceId: papers.id, citations: [{ sourceId: papers.id, page: "the invitation", text: "", quality: 1 }], ...over });
    const people = [{ id: "p1", name: "Ion Hariton", sex: "M", birth: {}, death: {}, periods: [], groups: [], spouseIds: [],
      events: [weak({ id: "e1", weakChecked: true }), weak({ id: "e2", year: 1876 }), weak({ id: "e3", year: 1877, weakChecked: true, citations: [{ sourceId: papers.id, page: "", text: "", quality: 3 }] })] }];
    const ged = exportGedcom(people, { sources: [papers], version: "7.0" });
    expect(ged.match(/1 EVEN Marries Elena/g)).toHaveLength(1);              // e2 unchecked, e3 not weak (a stale mark)
    expect(ged).toMatch(/0 @S1@ SOUR\n1 TITL Family papers/);
    const back = parseGedcom(ged);
    expect(back.people[0].events).toHaveLength(1);
    expect(back.people[0].events[0]).toMatchObject({ year: 1875, weakChecked: true, citations: [{ page: "the invitation", quality: 1 }] });
  });
  it("dedupeSources remaps the marriage's citations too", () => {
    const mine = createSource({ title: "Marriages 1875" });
    const { parsed } = dedupeSources(r, [mine]);
    expect(parsed.families[0].marriage.sourceId).toBe(mine.id);
    expect(parsed.families[0].marriage.citations.map((c) => c.sourceId)).toEqual([mine.id, s2.id]);
  });
});

describe("citationsOf", () => {
  it("a fact's citations, its source first when no citation names it; none for a fact without a source", () => {
    expect(citationsOf({ sourceId: "s1" })).toEqual([{ sourceId: "s1", page: "", text: "" }]);
    expect(citationsOf({ sourceId: "s1", citations: [{ sourceId: "s2", page: "p. 1", text: "" }] })).toEqual([{ sourceId: "s1", page: "", text: "" }, { sourceId: "s2", page: "p. 1", text: "" }]);
    const both = [{ sourceId: "s1", page: "f. 3", text: "x" }, { sourceId: "s2", page: "", text: "" }];
    expect(citationsOf({ sourceId: "s1", citations: both })).toEqual(both);
    expect(citationsOf({ citations: [{ page: "no source" }] })).toEqual([]);
    expect(citationsOf({})).toEqual([]);
    expect(citationsOf(null)).toEqual([]);
  });
});

describe("export and import again", () => {
  it("every citation of a fact is written back (PAGE, DATA TEXT) in both versions and reads back the same", () => {
    const src = { ...createSource({ title: "Letters" }), verified: true }, reg = { ...createSource({ title: "Register" }), verified: true };
    const people = [{ id: "p1", name: "Ana Popa", sex: "F", death: {}, periods: [], groups: [], spouseIds: [],
      birth: { year: 1880, verified: true, sourceId: src.id, citations: [{ sourceId: src.id, page: "f. 3", text: "born in March" }, { sourceId: reg.id, page: "no. 12", text: "" }] },
      events: [{ id: "e1", label: "Moved", type: "note", year: 1901, verified: true, sourceId: src.id, citations: [{ sourceId: src.id, page: "p. 7", text: "moved\nto Buzău" }] }] }];
    for (const version of ["5.5.1", "7.0"]) {
      const ged = exportGedcom(people, { sources: [src, reg], version });
      expect(ged).toMatch(/2 SOUR @S1@\n3 PAGE p\. 7\n3 DATA\n4 TEXT moved\n5 CONT to Buzău/);
      expect(ged).toMatch(/2 SOUR @S1@\n3 PAGE f\. 3\n3 DATA\n4 TEXT born in March\n2 SOUR @S2@\n3 PAGE no\. 12\n/);
      const back = parseGedcom(ged);
      const [bs, br] = ["Letters", "Register"].map((t) => back.sources.find((s) => s.title === t).id);
      expect(back.people[0].birth.citations).toEqual([{ sourceId: bs, page: "f. 3", text: "born in March" }, { sourceId: br, page: "no. 12", text: "" }]);
      expect(back.people[0].events[0].citations).toEqual([{ sourceId: bs, page: "p. 7", text: "moved\nto Buzău" }]);
      expect(back.skipped).toMatchObject({ tags: {}, records: {} });
    }
  });
  it("a fact with only a source (before citations) exports that source, as before", () => {
    const src = { ...createSource({ title: "Letters" }), verified: true };
    const people = [{ id: "p1", name: "Ana Popa", sex: "F", birth: { year: 1880, verified: true, sourceId: src.id }, death: {}, events: [], periods: [], groups: [], spouseIds: [] }];
    expect(exportGedcom(people, { sources: [src], version: "7.0" })).toMatch(/1 BIRT\n2 DATE 1880\n2 SOUR @S1@\n/);
  });
});

describe("the file", () => {
  it("UTF-16 with its byte-order mark, and UTF-8", () => {
    const text = "0 HEAD\n0 @I1@ INDI\n1 NAME Ștefan /Hariton/\n0 TRLR";
    const le = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer)]);
    expect(gedcomText(le)).toBe(text);
    expect(gedcomText(new TextEncoder().encode(text))).toBe(text);
  });
  it("a GEDZIP: gedcom.ged is read and its other files handed on; a .ged; a GEDCOM zip is told apart from a bundle", async () => {
    const zip = new JSZip();
    zip.file("gedcom.ged", OTHER);
    zip.file("media/a.jpg", new Uint8Array([1])); zip.file("media/b.jpg", new Uint8Array([2]));
    const gdz = file(await zip.generateAsync({ type: "uint8array" }), "tree.gdz");
    const r = await readGedcomFile(gdz);
    expect(r.people).toHaveLength(3);
    expect(r.media.map((m) => m.path).sort()).toEqual(["media/a.jpg", "media/b.jpg"]);
    expect(r.media[0].bytes).toBeInstanceOf(Uint8Array);
    expect(leftOutLine({ ...r.skipped, media: 2 })).toMatch(/2 media files \(not images Meridian reads, or the evidence layer is off\)\.$/);
    expect((await readGedcomFile(file(new TextEncoder().encode(OTHER), "tree.ged"))).people).toHaveLength(3);
    const gedZip = new JSZip(); gedZip.file("tree.ged", OTHER);
    expect(await isGedcomZip(file(await gedZip.generateAsync({ type: "uint8array" }), "tree.zip"))).toBe(true);
    const bundle = new JSZip(); bundle.file("project.json", "{}"); bundle.file("x.ged", OTHER);
    expect(await isGedcomZip(file(await bundle.generateAsync({ type: "uint8array" }), "b.zip"))).toBe(false);
  });
  it("a source with the same title and repository as one in the project is that source", () => {
    const r = parseGedcom(OTHER);
    const mine = { ...createSource({ title: "registre  Săhăteni" }), repository: "Arhivele Naționale Buzău" };
    const { parsed, newSources } = dedupeSources(r, [mine]);
    expect(newSources.map((s) => s.title)).toEqual(["Second register"]);
    expect(named(parsed, "Ion Hariton").birth.sourceId).toBe(mine.id);
    expect(named(parsed, "Ion Hariton").birth.citations.map((c) => c.sourceId)).toEqual([mine.id, newSources[0].id]);   // every citation follows
  });
});
