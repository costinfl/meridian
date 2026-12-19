import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { parseGedcom, parseGedcomDate, gedcomTree, exportGedcom } from "../gedcom.js";
import { gedcomText, readGedcomFile, isGedcomZip, dedupeSources, leftOutLine } from "../gedcomImport.js";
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
    expect(ion.events.map((e) => [e.label, e.type, e.year, e.qualifier ?? null])).toEqual([["Baptism", "birth", 1850, "about"], ["Census", "note", 1900, null]]);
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
    expect([f.partner1Id, f.partner2Id]).toEqual(["imp_I1", "imp_I2"]);
    expect(f.children.map((c) => c.personId)).toEqual(["imp_I3"]);
    expect(f.marriage).toEqual({ date: "JULIAN 12 OCT 1875", placeText: "Săhăteni" });
    expect(parseGedcomDate(f.marriage.date)).toMatchObject({ year: 1875, month: 10, day: 12, calendar: "julian" });
  });
  it("what is not read is counted, and said in one line", () => {
    expect(r.skipped.records).toEqual({ OBJE: 1, SUBM: 1 });
    expect(r.skipped.tags).toMatchObject({ _UID: 1, NOTE: 1, OBJE: 1, DIV: 1 });
    expect(r.skipped.tags.FAMS).toBeUndefined();            // relationships are read from FAM
    expect(r.skipped.tags.GIVN).toBeUndefined();
    expect(r.skipped.tags.SOUR).toBeUndefined();            // the second citation is read
    expect(r.skipped.tags.PLAC).toBeUndefined();            // the undated burial's place: counted once, as the event
    const line = leftOutLine(r.skipped);
    expect(line).toMatch(/^Left out: \d+ tags not read \(/);
    expect(line).toMatch(/_UID/);
    expect(line).toMatch(/1 OBJE record, 1 SUBM record, 1 event without a date\.$/);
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
