import { describe, it, expect } from "vitest";
import { exportGedcom, parseGedcom } from "../gedcom.js";
import { createEvent, createPeriod, createGroup, createSource } from "../models/project.js";

/* A person with one of every fact kind, all UNVERIFIED unless the test flips them. */
function samplePeople() {
  return [{
    id: "i1",
    name: "Ion Popescu",
    sex: "M",
    birth: { year: 1850, place: "Ploiești" },
    death: { year: 1921, place: "București" },
    events: [createEvent({ year: 1888, label: "Founded school", type: "achievement" })],
    periods: [createPeriod({ start: 1893, end: 1897, label: "Mayor" })],
    groups: [createGroup({ start: 1880, end: 1921, label: "Estate era", note: "Family lands" })],
    spouseIds: [],
  }];
}

describe("exportGedcom — verified gating", () => {
  it("always emits the INDI/FAM skeleton but no unverified facts", () => {
    const ged = exportGedcom(samplePeople(), { sources: [] });
    expect(ged).toContain("0 @I1@ INDI");
    expect(ged).toContain("1 NAME Ion /Popescu/");
    expect(ged).toContain("1 SEX M");
    expect(ged).toMatch(/^0 HEAD/);
    expect(ged.trimEnd()).toMatch(/0 TRLR$/);
    // nothing is verified → no facts
    expect(ged).not.toContain("1 BIRT");
    expect(ged).not.toContain("1 DEAT");
    expect(ged).not.toContain("1 EVEN");
    expect(ged).not.toContain("1 OCCU");
  });

  it("emits standard tags once the facts are marked verified", () => {
    const people = samplePeople();
    const p = people[0];
    p.birth.verified = true;
    p.death.verified = true;
    p.events[0].verified = true;
    p.periods[0].verified = true;
    p.groups[0].verified = true;

    const ged = exportGedcom(people, { sources: [] });
    expect(ged).toContain("1 BIRT");
    expect(ged).toContain("2 DATE 1850");
    expect(ged).toContain("2 PLAC Ploiești");
    expect(ged).toContain("1 DEAT");
    expect(ged).toContain("1 EVEN Founded school");
    expect(ged).toContain("2 TYPE achievement");
    expect(ged).toContain("1 OCCU Mayor");
    expect(ged).toContain("2 DATE FROM 1893 TO 1897");
    // group band has no standard tag → NOTE with the span
    expect(ged).toContain("1 NOTE Estate era (1880–1921)");
  });

  it("only marking one fact verified exports just that fact", () => {
    const people = samplePeople();
    people[0].birth.verified = true; // death stays unverified
    const ged = exportGedcom(people, { sources: [] });
    expect(ged).toContain("1 BIRT");
    expect(ged).not.toContain("1 DEAT");
  });
});

describe("exportGedcom — source citations", () => {
  it("emits a SOUR record only for a verified source cited by a verified item", () => {
    const src = createSource({ title: "Town records", verified: true, citation: "Popescu, I. (1890). Town records. Archive." });
    const people = samplePeople();
    people[0].events[0].verified = true;
    people[0].events[0].sourceId = src.id;

    const ged = exportGedcom(people, { sources: [src] });
    expect(ged).toContain("0 @S1@ SOUR");
    expect(ged).toContain("1 TITL Town records");
    expect(ged).toContain("2 SOUR @S1@"); // citation under the event
    expect(ged).toContain("Popescu, I. (1890)");
  });

  it("cites a source of a verified item whether or not the source is marked Verified (feature review, round 1)", () => {
    const src = createSource({ title: "Rumor", verified: false });
    const people = samplePeople();
    people[0].events[0].verified = true;
    people[0].events[0].sourceId = src.id;

    const ged = exportGedcom(people, { sources: [src] });
    expect(ged).toContain("2 SOUR @S1@");
    expect(ged).toContain("0 @S1@ SOUR\n1 TITL Rumor");
  });
});

describe("exportGedcom — family links", () => {
  it("builds a FAM record linking parents and child", () => {
    const people = [
      { id: "dad", name: "Gheorghe Popescu", sex: "M", birth: {}, death: {}, events: [], periods: [], groups: [], spouseIds: [] },
      { id: "mom", name: "Maria Popescu", sex: "F", birth: {}, death: {}, events: [], periods: [], groups: [], spouseIds: [] },
      { id: "kid", name: "Ion Popescu", sex: "M", fatherId: "dad", motherId: "mom", birth: {}, death: {}, events: [], periods: [], groups: [], spouseIds: [] },
    ];
    const ged = exportGedcom(people, { sources: [] });
    expect(ged).toContain("1 HUSB @DAD@");
    expect(ged).toContain("1 WIFE @MOM@");
    expect(ged).toContain("1 CHIL @KID@");
    expect(ged).toContain("1 FAMC @F1@"); // child references its family
  });
});

describe("parseGedcom", () => {
  const fixture = [
    "0 HEAD",
    "0 @I1@ INDI",
    "1 NAME Ion /Popescu/",
    "1 SEX M",
    "1 BIRT",
    "2 DATE 1850",
    "2 PLAC Ploiești",
    "1 OCCU Mayor",
    "2 DATE FROM 1893 TO 1897",
    "2 SOUR @S1@",
    "1 EVEN Founded school",
    "2 TYPE achievement",
    "2 DATE 1888",
    "1 NOTE Estate era (1880–1921). Family lands.",
    "0 @S1@ SOUR",
    "1 TITL Town records",
    "1 TEXT Popescu, I. (1890). Town records.",
    "0 TRLR",
  ].join("\n");

  it("reads INDI facts, OCCU, EVEN and NOTE back into the model", () => {
    const { people } = parseGedcom(fixture);
    expect(people).toHaveLength(1);
    const p = people[0];
    expect(p.name).toBe("Ion Popescu");
    expect(p.sex).toBe("M");
    expect(p.birth.year).toBe(1850);
    expect(p.birth.place).toBe("Ploiești");

    expect(p.periods[0]).toMatchObject({ start: 1893, end: 1897, label: "Mayor" });
    expect(p.events[0]).toMatchObject({ year: 1888, label: "Founded school", type: "achievement" });
    expect(p.groups[0]).toMatchObject({ start: 1880, end: 1921, label: "Estate era" });
  });

  it("imports every item as unverified", () => {
    const { people } = parseGedcom(fixture);
    const p = people[0];
    expect(p.periods[0].verified).toBe(false);
    expect(p.events[0].verified).toBe(false);
    expect(p.groups[0].verified).toBe(false);
  });

  it("reconstructs SOUR records and links them by sourceId", () => {
    const { people, sources } = parseGedcom(fixture);
    expect(sources).toHaveLength(1);
    expect(sources[0].title).toBe("Town records");
    expect(sources[0].citation).toContain("Popescu, I. (1890)");
    // the OCCU cited @S1@ → its sourceId points at the parsed source
    expect(people[0].periods[0].sourceId).toBe(sources[0].id);
  });

  it("drops empty/anonymous individuals with no facts", () => {
    const { people } = parseGedcom(["0 HEAD", "0 @I9@ INDI", "0 TRLR"].join("\n"));
    expect(people).toHaveLength(0);
  });
});

describe("GEDCOM round-trip", () => {
  it("verified facts survive export → parse", () => {
    const people = samplePeople();
    const p = people[0];
    p.birth.verified = true;
    p.death.verified = true;
    p.events[0].verified = true;
    p.periods[0].verified = true;

    const { people: back } = parseGedcom(exportGedcom(people, { sources: [] }));
    const q = back[0];
    expect(q.name).toBe("Ion Popescu");
    expect(q.birth.year).toBe(1850);
    expect(q.death.year).toBe(1921);
    expect(q.periods[0]).toMatchObject({ start: 1893, end: 1897, label: "Mayor" });
    expect(q.events[0]).toMatchObject({ year: 1888, label: "Founded school", type: "achievement" });
    // imported facts always come back unverified
    expect(q.events[0].verified).toBe(false);
  });
});

describe("day and month dates in GEDCOM (reviewer decision, 2026-12-15)", () => {
  const person = (birth, death, ev) => [{ id: "i1", name: "Ion Popescu", sex: "M", birth: { ...birth, verified: true }, death: { ...death, verified: true },
    events: [createEvent({ ...ev, label: "Baptism", type: "religious", verified: true })], periods: [], groups: [], spouseIds: [] }];

  it("writes a Julian day with its escape, a Gregorian day plainly, and a month alone", () => {
    const ged = exportGedcom(person({ year: 1850, month: 3, day: 12, calendar: "julian" }, { year: 1925, month: 3, day: 12, calendar: "gregorian" }, { year: 1850, month: 4, calendar: "gregorian" }), { sources: [] });
    expect(ged).toContain("1 BIRT\n2 DATE @#DJULIAN@ 12 MAR 1850");
    expect(ged).toContain("1 DEAT\n2 DATE 12 MAR 1925");
    expect(ged).toMatch(/1 EVEN Baptism\n2 TYPE religious\n2 DATE @#DGREGORIAN@ APR 1850/);   // Gregorian before 1919 says so
  });

  it("reads them back unchanged (round trip)", () => {
    const ged = exportGedcom(person({ year: 1850, month: 3, day: 12, calendar: "julian" }, { year: 1925, month: 3, day: 12, calendar: "gregorian" }, { year: 1850, month: 4, calendar: "gregorian" }), { sources: [] });
    const [p] = parseGedcom(ged).people;
    expect(p.birth).toMatchObject({ year: 1850, month: 3, day: 12, calendar: "julian" });
    expect(p.death).toMatchObject({ year: 1925, month: 3, day: 12, calendar: "gregorian" });
    expect(p.events[0]).toMatchObject({ year: 1850, month: 4, calendar: "gregorian" });
    expect(p.events[0]).not.toHaveProperty("day");
  });

  it("year-only dates and impossible days keep the year only; ABT and BET keep their qualifier (F4)", () => {
    const ged = exportGedcom(person({ year: 1850 }, { year: 1921 }, { year: 1888 }), { sources: [] });
    expect(ged).toContain("2 DATE 1850");
    const [p] = parseGedcom(ged).people;
    expect(p.birth).not.toHaveProperty("month");
    const odd = ["0 HEAD", "0 @I1@ INDI", "1 NAME Ana /Pop/", "1 BIRT", "2 DATE ABT 12 MAR 1850", "1 DEAT", "2 DATE 31 APR 1900", "1 EVEN Moved", "2 DATE BET 1880 AND 1885", "0 TRLR"].join("\n");
    const [q] = parseGedcom(odd).people;
    expect(q.birth).toEqual(expect.objectContaining({ year: 1850, month: 3, day: 12, qualifier: "about" }));
    expect(q.death.year).toBe(1900);
    expect(q.death).not.toHaveProperty("day");                                  // 31 April does not exist
    expect(q.events[0]).toMatchObject({ year: 1880, qualifier: "between", yearTo: 1885 });
    expect(q.events[0]).not.toHaveProperty("month");
  });
});

describe("a date without a calendar marker is guessed as the editor does (PR #23 review, a)", () => {
  const read = (date) => parseGedcom(["0 HEAD", "0 @I1@ INDI", "1 NAME Ana /Pop/", "1 BIRT", `2 DATE ${date}`, "0 TRLR"].join("\n")).people[0].birth;

  it("plain dates: Julian before the 1919 switch, Gregorian after; a marker wins", () => {
    expect(read("12 MAR 1850")).toMatchObject({ year: 1850, month: 3, day: 12, calendar: "julian" });
    expect(read("12 MAR 1925")).toMatchObject({ calendar: "gregorian" });
    expect(read("@#DGREGORIAN@ 12 MAR 1850")).toMatchObject({ calendar: "gregorian" });
    expect(read("@#DJULIAN@ 12 MAR 1925")).toMatchObject({ calendar: "julian" });
    expect(read("29 FEB 1900")).toMatchObject({ day: 29, calendar: "julian" });         // a Julian-only day, read as Julian
  });

  it("every calendar and era reads back unchanged", () => {
    const dates = [[1850, "julian"], [1850, "gregorian"], [1925, "julian"], [1925, "gregorian"]];
    for (const [year, calendar] of dates) {
      const people = [{ id: "i1", name: "Ion Pop", sex: "M", birth: { year, month: 3, day: 12, calendar, verified: true }, events: [], periods: [], groups: [], spouseIds: [] }];
      const ged = exportGedcom(people, { sources: [] });
      expect(parseGedcom(ged).people[0].birth, `${year} ${calendar}`).toMatchObject({ year, month: 3, day: 12, calendar });
    }
    const ged = exportGedcom([{ id: "i1", name: "Ion Pop", sex: "M", birth: { year: 1925, month: 3, day: 12, calendar: "gregorian", verified: true }, events: [], periods: [], groups: [], spouseIds: [] }], { sources: [] });
    expect(ged).toContain("2 DATE 12 MAR 1925");                                     // no marker where none is needed
  });
});

describe("GEDCOM: roles and groups with days and months (reviewer decision, 2026-12-16)", () => {
  const person = (periods, groups = []) => ({ id: "i1", name: "Ion Popa", sex: "M", birth: {}, death: {}, events: [], periods, groups, media: [], spouseIds: [] });

  it("a verified role exports each end's day, month and calendar, and the import reads them back", () => {
    const dated = createPeriod({ start: 1900, startMonth: 3, startDay: 12, startCalendar: "julian", end: 1925, endMonth: 6, endCalendar: "gregorian", label: "Notary", verified: true });
    const years = createPeriod({ start: 1880, end: 1890, label: "Clerk", verified: true });
    const marked = createPeriod({ start: 1905, startMonth: 1, startCalendar: "gregorian", end: 1906, label: "Mayor", verified: true });
    const ged = exportGedcom([person([dated, years, marked])], { sources: [] });
    expect(ged).toContain("2 DATE FROM @#DJULIAN@ 12 MAR 1900 TO JUN 1925");
    expect(ged).toContain("2 DATE FROM 1880 TO 1890");
    expect(ged).toContain("2 DATE FROM @#DGREGORIAN@ JAN 1905 TO 1906");      // Gregorian where Julian would be guessed
    const back = parseGedcom(ged).people[0].periods;
    expect(back.find((r) => r.label === "Notary")).toMatchObject({ start: 1900, startMonth: 3, startDay: 12, startCalendar: "julian", end: 1925, endMonth: 6, endCalendar: "gregorian" });
    expect(back.find((r) => r.label === "Notary")).not.toHaveProperty("endDay");
    const clerk = back.find((r) => r.label === "Clerk");
    expect(clerk).toMatchObject({ start: 1880, end: 1890 });
    expect(clerk).not.toHaveProperty("startMonth");
    expect(back.find((r) => r.label === "Mayor")).toMatchObject({ start: 1905, startMonth: 1, startCalendar: "gregorian", end: 1906 });
  });

  it("an unmarked month in another program's range is guessed as births are; odd ranges keep their years", () => {
    const ged = ["0 HEAD", "0 @I1@ INDI", "1 NAME Ion /Popa/", "1 OCCU Priest", "2 DATE FROM MAR 1850 TO 1860", "1 OCCU Teacher", "2 DATE FROM ABT 1870 TO 1880", "0 TRLR"].join("\n");
    const [priest, teacher] = parseGedcom(ged).people[0].periods;
    expect(priest).toMatchObject({ start: 1850, startMonth: 3, startCalendar: "julian", end: 1860 });
    expect(teacher).toMatchObject({ start: 1870, end: 1880 });
  });

  it("a group keeps its years in brackets and adds the exact range to the note", () => {
    const g = createGroup({ start: 1916, startMonth: 8, startDay: 27, startCalendar: "gregorian", end: 1918, label: "War years", note: "Mobilised", verified: true });
    const ged = exportGedcom([person([], [g])], { sources: [] });
    expect(ged).toContain("1 NOTE War years (1916–1918). 27 August 1916 – 1918. Mobilised");
    expect(parseGedcom(ged).people[0].groups[0]).toMatchObject({ start: 1916, end: 1918, label: "War years" });
  });
});
