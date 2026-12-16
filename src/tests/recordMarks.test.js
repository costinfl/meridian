import { describe, it, expect } from "vitest";
import { recordMarksFor, countLabel, recordEntriesFor, placeRecordList } from "../context/recordMarks.js";
import { buildLanes } from "../context/lanes.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";
import { searchLibrary } from "./searchHelpers.js";
import { linkRecordPlace } from "../gazetteer/linking.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";

// a snapshot by hand: records, their personas, and place assertions (linked or not)
const day = (y, m, d, cal = "gregorian") => toJdn(y, m, d, cal);
const rec = (id, kind, jdn, extra = {}) => ({ id, kind, regionIds: ["r1"], event: { asWritten: `${kind} ${id}`, earliestDay: jdn }, ...extra });
const place = (id, recordId, placeId, extra = {}) => ({ id, property: "event.place", subjectType: "record", subjectId: recordId, originalValue: "Săhăteni", normalizedValue: placeId ? { placeId } : null, status: "proposed", ...extra });
const snap = (o) => ({ records: [], personas: [], assertions: [], decisions: [], regions: [{ id: "r1", pageId: "pg1" }], pages: [{ id: "pg1", copyId: "c1" }], ...o });
const CHIPS = [{ key: "sahateni", placeId: "P1", label: "Săhăteni" }];

describe("Your records on the Local lane (recordMarks)", () => {
  it("counts kinds in order, with plurals", () => {
    expect(countLabel([{ kind: "marriage" }, { kind: "baptism" }, { kind: "baptism" }, { kind: "census" }])).toBe("2 baptisms, 1 marriage, 1 census entry");
    expect(countLabel([{ kind: "death" }])).toBe("1 death");
  });

  it("one mark per place and year, from linked readings (confirmed or proposed) and record.placeId", () => {
    const s = snap({
      records: [rec("a", "baptism", day(1850, 3, 1)), rec("b", "baptism", day(1850, 9, 2)), rec("c", "marriage", day(1850, 5, 5)),
        rec("d", "death", day(1866, 1, 1), { placeId: "P1" }), rec("e", "baptism", day(1851, 1, 1)), rec("f", "baptism", null)],
      personas: [{ recordId: "a", nameAsWritten: "Ştefan", role: "child" }, { recordId: "a", nameAsWritten: "Iohannes", role: "father" },
        { recordId: "c", nameAsWritten: "Ion", role: "groom" }, { recordId: "c", nameAsWritten: "Maria", role: "bride" }, { recordId: "d", nameAsWritten: "Anica", role: "informant" }],
      assertions: [place("x1", "a", "P1"), place("x2", "b", "P1"), place("x3", "c", "P1"), place("x5", "e", null), place("x6", "f", "P1")],
      decisions: [{ assertionId: "x1", status: "confirmed" }, { assertionId: "x3", status: "confirmed" }],
    });
    const { items, undated } = recordMarksFor(s, CHIPS);
    expect(items.map((i) => [i.id, i.year, i.label, i.proposed])).toEqual([["rec:sahateni:1850", 1850, "2 baptisms, 1 marriage", 1], ["rec:sahateni:1866", 1866, "1 death", 0]]);
    expect(undated).toEqual({ sahateni: 1 });
    const y1850 = items[0].records;
    expect(y1850.map((r) => [r.recordId, r.confirmed])).toEqual([["a", true], ["b", false], ["c", true]]);
    expect(y1850[0].names).toEqual(["Ştefan"]);            // the principal only
    expect(y1850[2].names).toEqual(["Ion", "Maria"]);
    expect(items[1].records[0].names).toEqual(["Anica"]);   // no principal: the first persona
    expect(y1850[0].open).toEqual({ copyId: "c1", pageId: "pg1", regionId: "r1" });

    // the place's whole list (PR #37): by date, undated last, the others as "name (role)"
    const { lists } = recordMarksFor(s, CHIPS);
    expect(lists.sahateni.map((r) => `${r.year}:${r.recordId}:${r.confirmed}`)).toEqual(["1850:a:true", "1850:c:true", "1850:b:false", "1866:d:true", "null:f:false"]);
    expect(lists.sahateni[0].others).toEqual(["Iohannes (father)"]);
    expect(lists.sahateni[0].personas.map((p) => `${p.name}:${p.role}:${p.principal}`)).toEqual(["Ştefan:child:true", "Iohannes:father:false"]);
    expect(lists.sahateni[4].when).toBe("baptism f");
  });

  it("placeRecordList: a chip's keys merged, each record once, kinds counted; the unlinked ones apart", () => {
    const e = (recordId, kind, day, year = day ? 1850 : null) => ({ recordId, kind, day, year, when: recordId });
    const lists = { sahateni: [e("a", "baptism", 10), e("c", "marriage", 30), e("u", "death", null)], "com sahateni": [e("a", "baptism", 10), e("b", "baptism", 20)] };
    const out = placeRecordList(lists, ["sahateni", "com sahateni"], { sahateni: [e("a", "baptism", 10), e("z", "baptism", 5)] });
    expect(out.list.map((r) => r.recordId)).toEqual(["a", "b", "c", "u"]);
    expect(out.kinds).toEqual([{ kind: "baptism", n: 2, label: "baptisms" }, { kind: "marriage", n: 1, label: "marriages" }, { kind: "death", n: 1, label: "deaths" }]);
    expect(out.undated).toBe(1);
    expect(out.unlinkedList.map((r) => r.recordId)).toEqual(["z"]);   // "a" is already linked here
    expect(placeRecordList({}, ["x"]).list).toEqual([]);
  });

  it("recordEntriesFor: entries for any records, by date, with no place confirmation", () => {
    const s = snap({ records: [rec("b", "baptism", day(1851, 1, 1)), rec("a", "baptism", day(1850, 1, 1))], personas: [{ recordId: "a", nameAsWritten: "Ion", role: "child" }] });
    expect(recordEntriesFor(s, ["b", "a", "nope"]).map((r) => [r.recordId, r.year, r.names, r.confirmed])).toEqual([["a", 1850, ["Ion"], undefined], ["b", 1851, [], undefined]]);
  });

  it("leaves out rejected and superseded readings; a later link wins over the record's placeId", () => {
    const s = snap({
      records: [rec("a", "baptism", day(1850, 3, 1)), rec("b", "baptism", day(1850, 4, 1), { placeId: "P1" })],
      assertions: [place("x1", "a", "P1"), place("x2", "a", "P2", { supersedesId: "x1" }), place("y1", "b", "P2")],
    });
    expect(recordMarksFor(s, CHIPS).items).toEqual([]);
    const rejected = snap({ records: [rec("a", "baptism", day(1850, 3, 1))], assertions: [place("x1", "a", "P1")], decisions: [{ assertionId: "x1", status: "rejected" }] });
    expect(recordMarksFor(rejected, CHIPS).items).toEqual([]);
    expect(recordMarksFor(s, []).items).toEqual([]);
  });

  it("a record also counts where a person in it lived (a linked residence), once per place; undated ones are counted per place", () => {
    const home = (id, personaId, placeId, extra = {}) => ({ id, property: "residence", subjectType: "persona", subjectId: personaId, originalValue: "Săhăteni", normalizedValue: { placeId }, status: "proposed", ...extra });
    const s = snap({
      records: [rec("d", "death", day(1866, 3, 26)), rec("e", "death", null), rec("g", "baptism", day(1850, 1, 2))],
      personas: [{ id: "p1", recordId: "d", nameAsWritten: "Loti", role: "deceased" }, { id: "p2", recordId: "d", nameAsWritten: "Cristescu", role: "informant" },
        { id: "p3", recordId: "e", nameAsWritten: "Ana", role: "deceased" }, { id: "p4", recordId: "g", nameAsWritten: "Ion", role: "child" }],
      assertions: [place("x1", "d", "P2"), home("h1", "p1", "P1"), home("h2", "p2", "P1"), home("h3", "p3", "P1"), place("x4", "g", "P1"), home("h4", "p4", "P1"),
        home("h5", "p2", "P3", { status: "rejected" })],
      decisions: [{ assertionId: "h2", status: "confirmed" }, { assertionId: "x4", status: "confirmed" }],
    });
    const chips = [...CHIPS, { key: "craiova", placeId: "P2" }, { key: "other", placeId: "P3" }];
    const { items, undated } = recordMarksFor(s, chips);
    expect(items.map((i) => i.id)).toEqual(["rec:sahateni:1850", "rec:craiova:1866", "rec:sahateni:1866"]);
    const lived = items.find((i) => i.id === "rec:sahateni:1866");
    expect(lived.records[0]).toMatchObject({ recordId: "d", names: ["Loti"], residents: ["Loti", "Cristescu"], confirmed: true });
    expect(items.find((i) => i.id === "rec:craiova:1866").records[0]).toMatchObject({ residents: [], confirmed: false });
    // its own event place there: counted once, not as "lived here"
    expect(items[0].records).toHaveLength(1);
    expect(items[0].records[0]).toMatchObject({ residents: [], confirmed: true });
    expect(undated).toEqual({ sahateni: 1 });
  });

  it("the year is the Gregorian year: Julian 25 December 1850 falls in 1851", () => {
    const s = snap({ records: [rec("a", "baptism", day(1850, 12, 25, "julian"))], assertions: [place("x1", "a", "P1")] });
    expect(recordMarksFor(s, CHIPS).items[0].year).toBe(1851);
  });

  it("a linked record of the 1866 death page lands on its chip, with its page", async () => {
    const { library, copies } = await searchLibrary();
    const craiova = await library.places.createPlace({ kind: "settlement" });
    await library.places.addName({ placeId: craiova.id, name: "Craiova", language: "ro" });
    let s = await library.searchIndex.snapshot();
    const a = s.assertions.find((x) => x.property === "event.place" && x.subjectType === "record");
    expect(recordMarksFor(s, [{ key: "craiova", placeId: craiova.id }]).items).toEqual([]);   // not linked yet
    await linkRecordPlace({ library, assertionId: a.id, placeId: craiova.id });
    s = await library.searchIndex.snapshot();
    const [mark] = recordMarksFor(s, [{ key: "craiova", placeId: craiova.id }]).items;
    expect(mark).toMatchObject({ year: 1866, label: "1 death", proposed: 0 });
    expect(mark.records[0]).toMatchObject({ names: ["Șfatu Loti"], open: { copyId: copies.c2.id } });
  });

  it("buildLanes puts them on their Local chip and counts them; not on a chip that is not on the board", () => {
    const people = SAMPLE_PEOPLE.filter((p) => p.id === "i1" || p.id === "i5");
    const items = [{ id: "rec:sahateni:1850", kind: "records", year: 1850, end: null, chip: "sahateni", source: "records", label: "1 baptism", proposed: 1, records: [] },
      { id: "rec:cluj:1850", kind: "records", year: 1850, end: null, chip: "cluj", source: "records", label: "1 baptism", proposed: 0, records: [] }];
    const before = buildLanes({ people, source: "builtin" }).find((l) => l.id === "local");
    const local = buildLanes({ people, source: "builtin", records: items }).find((l) => l.id === "local");
    expect(local.items.filter((i) => i.kind === "records").map((i) => i.id)).toEqual(["rec:sahateni:1850"]);
    const c = (l) => l.chips.find((x) => x.key === "sahateni").count;
    expect(c(local)).toBe(c(before) + 1);
    const withUndated = buildLanes({ people, source: "builtin", records: items, undatedRecords: { sahateni: 3 } }).find((l) => l.id === "local");
    expect(withUndated.chips.find((x) => x.key === "sahateni").undated).toBe(3);
    expect(local.chips.find((x) => x.key === "sahateni").undated).toBeUndefined();
  });
});
