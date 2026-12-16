import { describe, it, expect } from "vitest";
import { personRecordsFor, factsOf, factChoicesFor, recordFactOffer } from "../conclusions/personRecords.js";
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
    expect(personRecordsFor(snap, { ...project, personaLinks: [] }, ["i1"])).toEqual({});
  });

  it("factsOf: labelled facts that carry assertions", () => {
    expect(factsOf(project.people[0]).map((f) => f.label)).toEqual(["Birth", "Son born"]);
  });

  it("records waiting in Matches (candidates) come apart, not twice when also accepted, and not when asked without", () => {
    const p = { ...project, personaLinks: [link("l1", "i1", "c1"), link("c1x", "i1", "c1", "candidate"), link("c2", "i1", "g", "candidate"), link("c3", "i2", "h", "candidate")] };
    const out = personRecordsFor(snap, p, ["i1", "i2"]);
    expect(out.i1.marks.map((m) => m.year)).toEqual([1850]);
    expect(out.i1.waitingMarks.map((m) => [m.year, m.waiting, m.records.map((r) => `${r.kind}:${r.role}:${r.waiting}`)])).toEqual([[1878, true, ["marriage:witness:true"]]]);
    expect(out.i1.count).toBe(1);
    expect(out.i2).toMatchObject({ marks: [], waitingMarks: [], list: [], undated: 0, count: 0 });   // only an undated candidate:
    expect(out.i2.waitingList.map((e) => [e.kind, e.year, e.waiting])).toEqual([["census", null, true]]);   // listed, not drawn
    expect(personRecordsFor(snap, p, ["i1"], { waiting: false }).i1.waitingMarks).toEqual([]);
  });

  it("the facts offered for a record not used yet: the likely one first", () => {
    const person = { id: "i1", birth: { year: 1850 }, death: { year: 1927 }, events: [{ id: "e1", label: "Marries Elena", type: "marriage", year: 1875 }, { id: "e2", label: "Moves", year: 1890 }], periods: [{ id: "r", label: "Mayor", start: 1893, end: 1897 }] };
    const labels = (r, y) => factChoicesFor(person, r, y).map((f) => `${f.label}${f.suggested ? "*" : ""}`);
    expect(labels({ kind: "baptism", role: "child" }, 1850)).toEqual(["Birth*", "Death", "Marries Elena", "Moves", "Mayor"]);
    expect(labels({ kind: "baptism", role: "father" }, 1878)).toEqual(["Birth", "Death", "Marries Elena", "Moves", "Mayor"]);
    expect(labels({ kind: "burial", role: "deceased" }, 1927)).toEqual(["Death*", "Birth", "Marries Elena", "Moves", "Mayor"]);
    expect(labels({ kind: "marriage", role: "groom" }, 1875)).toEqual(["Marries Elena*", "Birth", "Death", "Moves", "Mayor"]);
    expect(factChoicesFor(person, { kind: "marriage" }, 1875)[0]).toMatchObject({ kind: "event", item: { id: "e1" } });
  });

  it("the list: every record in date order, undated last, with its year", () => {
    const out = personRecordsFor(snap, project, ["i1"]);
    expect(out.i1.list.map((e) => `${e.year}:${e.kind}:${e.role}:${e.used.length ? "used" : "-"}`)).toEqual([
      "1850:baptism:child:used", "1851:baptism:godparent:-", "1878:baptism:father:used", "1878:marriage:witness:-", "null:census:head:-",
    ]);
    expect(out.i1.undated).toBe(1);
    // the other people of each record, not the person's own personas (PR #35 review, b)
    expect(out.i1.list[0].others).toEqual(["Ioan Hariton (father)"]);
    expect(out.i1.list[1].others).toEqual([]);
  });

  it("usedFacts (PR #36): per record, the facts with the ids Detach may take off (attached with Attach only)", () => {
    const withEntry = { ...project, conclusionEvidence: [{ id: "ce", conclusion: { kind: "fact", id: "i1#birth" }, assertionId: "a-date", stance: "supports" }] };
    const out = personRecordsFor(snap, withEntry, ["i1"]);
    expect(out.i1.list[0].usedFacts).toEqual([{ label: "Birth", kind: "birth", factId: null, assertionIds: ["a-date"] }]);
    expect(out.i1.list[2].usedFacts).toEqual([]);   // "Son born" rests on a-name without an Attach entry: not offered
    expect(personRecordsFor(snap, project, ["i1"]).i1.list[0].usedFacts).toEqual([]);
  });

  it("onceUsed (PR #36 review, b): the facts a record was detached from, not those it is still evidence for", () => {
    const detached = (fact, assertionId) => ({ id: `ce-${assertionId}`, conclusion: { kind: "fact", id: fact }, assertionId, stance: "supports", detachedAt: "2026-12-16T10:00:00.000Z" });
    const p = { ...project, people: project.people.map((x) => (x.id === "i1" ? { ...x, death: { year: 1900, assertionIds: [] } } : x)),
      conclusionEvidence: [detached("i1#death", "a-date"), detached("i1#birth", "a-date")] };
    const out = personRecordsFor(snap, p, ["i1"]);
    expect(out.i1.list[0].onceUsed).toEqual(["Death"]);   // Birth: still evidence for it (a-date is on the birth)
    expect(out.i1.list[1].onceUsed).toEqual([]);
  });

  it("recordFactOffer (reviewer's choices, 2026-12-16): the missing fact a record can add, by kind and role", () => {
    const date = (y, m, d, status = "confirmed") => ({ id: "d1", status, normalizedValue: { earliestDay: day(y, m, d), latestDay: day(y, m, d), precision: "day", calendar: "gregorian" } });
    const place = { id: "p1", status: "proposed", originalValue: "Săhăteni" };
    const none = { id: "x", events: [] }, born = { id: "y", birth: { year: 1850 }, death: { year: 1900 }, events: [{ type: "marriage", year: 1876 }] };
    expect(recordFactOffer(none, { kind: "baptism", roles: ["child"], year: 1850, date: date(1850, 3, 12), place })).toEqual({
      factKind: "birth", label: "Birth", kind: "baptism", year: 1850, date: { month: 3, day: 12, calendar: "gregorian" }, place: "Săhăteni", assertionIds: ["d1", "p1"], needsConfirm: true });
    expect(recordFactOffer(born, { kind: "baptism", roles: ["child"], year: 1850 })).toBeNull();            // has a birth
    expect(recordFactOffer(none, { kind: "baptism", roles: ["godparent"], year: 1850 })).toBeNull();        // not theirs
    expect(recordFactOffer(none, { kind: "burial", roles: ["deceased"], year: 1900, date: date(1900, 1, 2) })).toMatchObject({ factKind: "death", needsConfirm: false });
    expect(recordFactOffer(none, { kind: "marriage", roles: ["groom"], year: 1876 })).toMatchObject({ factKind: "event", label: "Marriage", date: null, place: "", assertionIds: [] });
    expect(recordFactOffer(born, { kind: "marriage", roles: ["bride"], year: 1877 })).toBeNull();          // a marriage within a year
    expect(recordFactOffer(born, { kind: "marriage", roles: ["bride"], year: 1880 })).toMatchObject({ label: "Marriage" });
    expect(recordFactOffer(none, { kind: "marriage", roles: ["witness"], year: 1876 })).toBeNull();
    expect(recordFactOffer(none, { kind: "census", roles: ["head"], year: 1838 })).toMatchObject({ factKind: "event", label: "Census", kind: "census" });
    expect(recordFactOffer(none, { kind: "baptism", roles: ["child"], year: null })).toBeNull();            // undated
  });

  it("personRecordsFor: addOffer on records not used yet, from the record's current readings", () => {
    const s2 = { ...snap, assertions: [...snap.assertions, { id: "pl", subjectType: "record", subjectId: "bap", property: "event.place", originalValue: "Săhăteni", status: "proposed" },
      { id: "pl0", subjectType: "record", subjectId: "bap", property: "event.place", originalValue: "Sahateni", status: "proposed" }].map((a) => (a.id === "pl" ? { ...a, supersedesId: "pl0" } : a)) };
    const p2 = { ...project, personaLinks: [...project.personaLinks, link("l10", "i2", "c1")] };
    const out = personRecordsFor(s2, p2, ["i1", "i2"]);
    // i1: every dated record is used or not theirs to add from; the census is undated
    expect(out.i1.list.map((e) => `${e.kind}:${e.role}:${e.addOffer?.label ?? "-"}`)).toEqual([
      "baptism:child:-", "baptism:godparent:-", "baptism:father:-", "marriage:witness:-", "census:head:-"]);
    // i2 has no birth: the baptism where they are the child offers it, with its current place reading (not the superseded one)
    expect(out.i2.list[0].addOffer).toMatchObject({ factKind: "birth", label: "Birth", year: 1850, place: "Săhăteni", assertionIds: ["a-date", "pl"] });
  });
});
