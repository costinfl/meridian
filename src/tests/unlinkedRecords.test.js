import { describe, it, expect } from "vitest";
import { unlinkedFor, nameCores } from "../context/unlinkedRecords.js";
import { buildLanes, chipAliases, lookupsFor } from "../context/lanes.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";

const occ = (recordId, placeId = null, property = "event.place") => ({ kind: "record", recordId, placeId, property });
const group = (key, text, occurrences, extra = {}) => ({ key, text, occurrences, skipped: false, ...extra });

describe("records read at a chip's place but not linked (unlinkedRecords)", () => {
  it("the cores of a place's names", () => {
    expect(nameCores([{ name: "Săhăteni" }, { name: "Comuna Săhăteni" }, { name: "Sahateni" }, { name: "Sihăteni" }])).toEqual(["sahateni", "sihateni"]);
  });

  it("matches the chip's key, 'com. X' and an old name; counts distinct records not linked", () => {
    const groups = [
      group("sahateni", "Săhăteni", [occ("r1"), occ("r1", null, "residence"), occ("r2", "P1")]),
      group("com sahateni", "com. Săhăteni", [occ("r3")]),
      group("sihateni", "Sihăteni", [occ("r4")]),
      group("craiova", "Craiova", [occ("r5")]),
      group("buzau", "Buzău", [{ kind: "tree", personId: "i1" }]),
    ];
    const out = unlinkedFor(groups, [{ key: "sahateni", placeId: "P1", names: ["sahateni", "sihateni"] }]);
    expect(out).toEqual({ sahateni: { count: 3, keys: ["sahateni", "com sahateni", "sihateni"], texts: ["Săhăteni", "com. Săhăteni", "Sihăteni"], recordIds: ["r1", "r3", "r4"] } });
  });

  it("leaves out linked texts, skipped ones, and a name two chips share", () => {
    const groups = [group("sahateni", "Săhăteni", [occ("r1", "P9")]), group("ploiesti", "Ploiești", [occ("r2")], { skipped: true }), group("pietroasa", "Pietroasa", [occ("r3")])];
    const chips = [{ key: "sahateni", placeId: "P1", names: ["sahateni", "pietroasa"] }, { key: "ploiesti", placeId: "P2", names: ["ploiesti", "pietroasa"] }];
    expect(unlinkedFor(groups, chips)).toEqual({});
  });

  it("buildLanes puts the count on the Local chip", () => {
    const people = SAMPLE_PEOPLE.filter((p) => p.id === "i1" || p.id === "i5");
    const local = buildLanes({ people, source: "builtin", unlinkedRecords: { sahateni: { count: 2, keys: ["com sahateni"], texts: ["com. Săhăteni"] } } }).find((l) => l.id === "local");
    expect(local.chips.find((c) => c.key === "sahateni").unlinked.count).toBe(2);
    expect(local.chips.find((c) => c.key === "ploiesti").unlinked).toBeUndefined();
  });

  it("one place, one chip: a text not linked joins the linked place whose names carry its core; two texts of one place join", () => {
    const resolved = {
      sahateni: { placeId: "P1", auto: false, cores: ["sahateni", "sihateni"] },
      "sat sahateni": { placeId: "P1", auto: true, cores: ["sahateni", "sihateni"] },
      ploiesti: { placeId: "P2", auto: true, cores: ["ploiesti"] },
      "orasul ploiesti": { placeId: "P2", auto: true, cores: ["ploiesti"] },
      x: "none",
    };
    const keys = ["sat sahateni", "com sahateni", "sihateni", "sahateni", "ploiesti", "orasul ploiesti", "pietroasa", "x"];
    // the confirmed link's text is kept for P1; for P2 (both suggestions) the first on the board
    expect(chipAliases(keys, resolved)).toEqual({ "sat sahateni": "sahateni", "com sahateni": "sahateni", sihateni: "sahateni", "orasul ploiesti": "ploiesti" });
    // a name two linked places carry joins neither; "none" stays its own
    expect(chipAliases(["a", "b", "com pietroasa"], { a: { placeId: "P1", cores: ["pietroasa"] }, b: { placeId: "P2", cores: ["pietroasa"] } })).toEqual({});
    expect(chipAliases(["sahateni", "com sahateni"], { sahateni: { placeId: "P1", cores: ["sahateni"] }, "com sahateni": "none" })).toEqual({});
  });

  it("the joined chip: spans together, 'also written', the built-in events and records of either text, and no search for the other text", () => {
    const born = { id: "a", name: "Ana Pop", birth: { year: 1850, place: "com. Săhăteni" }, death: { year: 1900 } };
    const lived = { id: "b", name: "Ion Pop", birth: { year: 1870, place: "Săhăteni" }, death: { year: 1930 } };
    const resolved = { sahateni: { qid: null, label: "Săhăteni", placeId: "P1", auto: false, cores: ["sahateni"] } };
    const local = buildLanes({ people: [born, lived], resolved, source: "builtin",
      records: [{ id: "rec:sahateni:1851", kind: "records", year: 1851, end: null, chip: "sahateni", source: "records", label: "1 baptism", proposed: 0, records: [] }],
      undatedRecords: { sahateni: 2 } }).find((l) => l.id === "local");
    expect(local.chips.map((c) => c.key)).toEqual(["sahateni"]);
    expect(local.chips[0].title).toBe("Săhăteni (also written com. Săhăteni)");
    expect(local.chips[0].people).toEqual(["Ana", "Ion"]);
    expect(local.chips[0].undated).toBe(2);
    const items = local.items.filter((i) => i.chip === "sahateni");
    expect(items.some((i) => i.kind === "records" && i.opacity === 1)).toBe(true);      // 1851: Ana was there
    expect(items.some((i) => i.source === "builtin")).toBe(true);
    expect(lookupsFor([born, lived], { resolved }).unresolved).toEqual([]);
  });
});
