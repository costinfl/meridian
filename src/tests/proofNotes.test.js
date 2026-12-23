import { describe, it, expect } from "vitest";
import { conclusionOf, writeConclusion, removeConclusion, restoreConclusion, currentConclusions } from "../conclusions/proofNotes.js";

const s = { kind: "fact", id: "ion#birth" }, tie = { kind: "parent", id: "ion>ana" };
describe("written conclusions", () => {
  it("write, reword (the earlier wording stays), the same words change nothing", () => {
    const a = writeConclusion({ proofNotes: [] }, s, " The register is older. ");
    const b = writeConclusion(a, s, "The register was written that week.");
    expect(conclusionOf(b, s).current.text).toBe("The register was written that week.");
    expect(conclusionOf(b, s).earlier.map((n) => n.text)).toEqual(["The register is older."]);
    expect(b.proofNotes[0]).toEqual(a.proofNotes[0]);
    expect(writeConclusion(b, s, "The register was written that week. ")).toBe(b);
    expect(() => writeConclusion(b, s, "  ")).toThrow(/Write why/);
  });
  it("remove keeps it readable; written again it starts anew; restore puts one subject back", () => {
    const a = writeConclusion(writeConclusion({}, s, "one"), tie, "her mother");
    const gone = removeConclusion(a, s);
    expect(conclusionOf(gone, s)).toMatchObject({ current: null, earlier: [{ text: "one" }] });
    expect(conclusionOf(writeConclusion(gone, s, "two"), s)).toMatchObject({ current: { text: "two" }, earlier: [{ text: "one" }] });
    expect(currentConclusions(gone)).toEqual(new Map([["parent|ion>ana", "her mother"]]));
    expect(conclusionOf(restoreConclusion(gone, s, a.proofNotes), s).current.text).toBe("one");
  });
});
