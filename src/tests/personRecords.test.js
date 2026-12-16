import { describe, it, expect } from "vitest";
import { personRecordsFor, factsOf } from "../conclusions/personRecords.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";

const day = (y, m, d, cal = "gregorian") => toJdn(y, m, d, cal);
const rec = (id, kind, jdn) => ({ id, kind, regionIds: ["r1"], event: { asWritten: `${kind} ${id}`, earliestDay: jdn } });
const link = (id, personId, personaId, status = "accepted", extra = {}) => ({ id, personId, personaId, status, ...extra });
const snap = {
  records: [rec("bap", "baptism", day(1850, 3, 12, "julian")), rec("bap2", "baptism", day(1878, 5, 1)), rec("mar", "marriage", day(1878, 9, 9)),
    rec("cen", "census", null), rec("late", "baptism", day(1850, 12, 25, "julian"))],
  personas: [
    { id: "c1", recordId: "bap", role: "child", nameAsWritten: "Dumitru Hariton" }, { id: "f1", recordId: "bap", role: "father", nameAsWritten: "Ioan Hariton" },
    { id: "f2", recordId: "bap2", role: "father", nameAsWritten: "Dumitru Hariton" }, { id: "g", recordId: "mar", role: "witness", nameAsWritten: "D. Hariton" },
    { id: "h", recordId: "cen", role: "head", nameAsWritten: "Dumitru" }, { id: "w", recordId: "late", role: "godparent", nameAsWritten: "Dumitru" },
  ],
  assertions: [
    { id: "a-date", subjectType: "record", subjectId: "bap", property: "event.date" },
    { id: "a-name", subjectType: "persona", subjectId: "f2", property: "name" },
  ],
  regions: [{ id: "r1", pageId: "pg" }], pages: [{ id: "pg", copyId: "cp" }],
};
const project = {
  people: [{ id: "i1", birth: { year: 1850, assertionIds: ["a-date"] }, events: [{ id: "e", label: "Son born", year: 1878, assertionIds: ["a-name"] }] }, { id: "i2" }],
  personaLinks: [link("l1", "i1", "c1"), link("l2", "i2", "f1"), link("l3", "i1", "f2"), link("l4", "i1", "g"), link("l5", "i1", "h"), link("l6", "i1", "w"),
    link("l7", "i1", "f1", "rejected"), link("l8", "i2", "g", "accepted"), link("l9", "i2", "g", "rejected", { supersedesId: "l8" })],
};

describe("records on a person's lane (personRecords)", () => {
  it("every role of the accepted personas, one mark a year, used or not, undated counted", () => {
    const out = personRecordsFor(snap, project, ["i1", "i2"]);
    expect(out.i1.marks.map((m) => [m.year, m.records.map((r) => `${r.kind}:${r.role}`), m.used])).toEqual([
      [1850, ["baptism:child"], true],                       // Julian 12 March 1850 = 24 March
      [1851, ["baptism:godparent"], false],                  // Julian 25 Dec 1850 = 6 Jan 1851
      [1878, ["baptism:father", "marriage:witness"], false],
    ]);
    expect(out.i1.marks[0].records[0]).toMatchObject({ used: ["Birth"], names: ["Dumitru Hariton"], open: { copyId: "cp", pageId: "pg", regionId: "r1" } });
    expect(out.i1.marks[2].records.map((r) => r.used)).toEqual([["Son born"], []]);   // through a persona's assertion
    expect(out.i1).toMatchObject({ undated: 1, count: 5 });
    // i2: father at the same baptism (not used by any fact of i2); the witness link was rejected later
    expect(out.i2.marks.map((m) => [m.year, m.records[0].role, m.used])).toEqual([[1850, "father", false]]);
  });

  it("nothing for people not asked for, nor without accepted links", () => {
    expect(personRecordsFor(snap, project, ["i2"]).i1).toBeUndefined();
    expect(personRecordsFor(snap, { ...project, personaLinks: [link("x", "i1", "c1", "candidate")] }, ["i1"])).toEqual({});
  });

  it("factsOf: labelled facts that carry assertions", () => {
    expect(factsOf(project.people[0]).map((f) => f.label)).toEqual(["Birth", "Son born"]);
  });
});
