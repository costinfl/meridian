import { describe, it, expect } from "vitest";
import { unlinkedFor, nameCores } from "../context/unlinkedRecords.js";
import { buildLanes } from "../context/lanes.js";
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
    expect(out).toEqual({ sahateni: { count: 3, keys: ["sahateni", "com sahateni", "sihateni"], texts: ["Săhăteni", "com. Săhăteni", "Sihăteni"] } });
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
});
