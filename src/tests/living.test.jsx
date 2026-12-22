import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import { livingStatuses } from "../models/living.js";
import { withholdLiving } from "../gedcomLiving.js";
import { exportGedcom, parseGedcom } from "../gedcom.js";
import { createProject, createSource, normalizeProject } from "../models/project.js";
import { setCoupleFact } from "../models/coupleFacts.js";
import GedcomExport from "../components/GedcomExport.jsx";

afterEach(() => cleanup());

describe("who counts as living", () => {
  const st = (p, others = []) => livingStatuses([{ id: "x", ...p }, ...others], { year: 2026 }).get("x");
  it.each([
    ["the researcher's word first", { living: "no", birth: { year: 2001 } }, false, "set"],
    ["also yes over a death", { living: "yes", death: { year: 1900 } }, true, "set"],
    ["a death without a year", { birth: { year: 1980 }, death: { place: "Buzău" } }, false, "death"],
    ["a burial event", { birth: { year: 1980 }, events: [{ type: "death-note", label: "Burial" }] }, false, "death"],
    ["a relative's death on the lane is not theirs", { birth: { year: 1980 }, events: [{ type: "death-note", label: "Father dies", year: 2010 }] }, true, "birth"],
    ["born 99 years ago", { birth: { year: 1927 } }, true, "birth"],
    ["born 100 years ago", { birth: { year: 1926 } }, false, "birth"],
    ["possibly born later: about 1923", { birth: { year: 1923, qualifier: "about" } }, true, "birth"],
    ["an old event bounds the birth", { events: [{ type: "note", label: "School", year: 1900 }] }, false, "dates"],
    ["a recent event does not", { events: [{ type: "note", label: "School", year: 1990 }] }, true, "dates"],
    ["nothing known", {}, true, "unknown"],
  ])("%s", (_, p, living, why) => expect(st(p)).toEqual({ living, why }));
  it("worked out from children and grandchildren, also when the tree has a loop", () => {
    expect(st({}, [{ id: "c", fatherId: "x", birth: { year: 1936 } }])).toEqual({ living: false, why: "relatives" });
    expect(st({}, [{ id: "c", fatherId: "x", birth: { year: 1950 } }])).toEqual({ living: true, why: "relatives" });
    expect(st({}, [{ id: "c", motherId: "x" }, { id: "g", fatherId: "c", birth: { year: 1948 } }])).toEqual({ living: false, why: "relatives" });
    expect(st({ fatherId: "c" }, [{ id: "c", fatherId: "x" }]).living).toBe(true);
  });
});

// Radu (living) is the son of Ion and Ana (dead), married to Zoe (dead); he shares a census record with Ion
const src = createSource({ title: "Civil register" });
const SECRET = /radu|2001|secret|1990/i;
const tree = () => {
  let p = normalizeProject({ ...createProject("T"), people: [
    { id: "ion", name: "Ion Pop", sex: "M", birth: { year: 1900, verified: true }, death: { year: 1980, verified: true }, spouseIds: ["ana"] },
    { id: "ana", name: "Ana Pop", sex: "F", birth: { year: 1905, verified: true }, death: { year: 1981, verified: true }, spouseIds: ["ion"] },
    { id: "radu", name: "Radu Pop", sex: "M", fatherId: "ion", motherId: "ana", spouseIds: ["zoe"], birth: { year: 2001, place: "Secretville", verified: true, sourceId: src.id },
      events: [{ id: "s", label: "Secret job", type: "note", year: 2020, verified: true }] },
    { id: "zoe", name: "Zoe Dinu", sex: "F", spouseIds: ["radu"], birth: { year: 1960, verified: true }, death: { year: 2020, verified: true },
      events: [{ id: "z", label: "Marries Radu Pop", type: "marriage", year: 1990, verified: true }, { id: "k", label: "Teacher", type: "note", year: 1985, verified: true }] },
  ], families: undefined });
  const f = p.families.find((x) => x.partner1Id === "radu" || x.partner2Id === "radu");
  p = setCoupleFact(p, f.id, "divorce", { year: 1990, place: "Secretville", verified: true });
  return p;
};
const cit = (recordId, text, imageKey, pageId) => ({ sourceId: "L", page: `${["r1", "r2"].includes(recordId) ? "secret file" : "register"}.jpg, page 3`, pageOnly: "page 3", text, recordId, pageId, imageKey });
const evidence = () => ({
  sources: [{ id: "L", title: "Registers" }],
  factCitations: { "radu#birth": [cit("r1", "Radu, born 2001", "k1", "pg1")], "ion#birth": [cit("r1", "Ion and Radu", "k1", "pg1"), cit("r9", "Ion alone", "k9", "pg9"), cit("r8", "Ion", "page:pg1", "pg1")] },
  linkedRecords: {
    radu: [{ recordId: "r2", kind: "census", years: [1990, 1990], event: null, linkedPersonIds: ["radu", "ion"], citation: cit("r2", "Radu, son", "k2", "pg2") }],
    ion: [{ recordId: "r2", kind: "census", kindLabel: "census", years: [1990, 1990], event: { earliest: "1990-01-01" }, linkedPersonIds: ["radu", "ion"], citation: cit("r2", "Ion, head, with Radu", "k2", "pg2") }],
  },
  images: [{ key: "k1", pageId: "pg1", box: { x0: 0, y0: 0, x1: 0.5, y1: 0.5 } }, { key: "k9", pageId: "pg9", box: null }, { key: "k2", pageId: "pg2", box: null }, { key: "page:pg1", pageId: "pg1", box: { x0: 0, y0: 0, x1: 1, y1: 1 } }],
});

describe("a GEDCOM without the details of the living", () => {
  const write = (mode, version = "7.0") => {
    const p = tree();
    const w = withholdLiving({ people: p.people, families: p.families, evidence: evidence() }, ["radu"], mode);
    const media = new Map(w.evidence.images.map((i) => [i.key, { path: `media/${i.key}.jpg`, format: "jpg", mime: "image/jpeg", title: "" }]));
    return { w, ged: exportGedcom(w.people, { families: w.families, sources: [src], evidence: w.evidence, media, version }) };
  };
  it.each(["5.5.1", "7.0"])("%s: as “Living”, the whole file says nothing of him, and the family links hold", (version) => {
    const { w, ged } = write("living", version);
    expect(ged).not.toMatch(SECRET);
    expect(ged).toMatch(/0 @LIVING1@ INDI\n1 NAME Living\n1 FAMC/);
    expect(ged).toMatch(/1 CHIL @LIVING1@/);
    expect(ged).not.toMatch(/MARR|DIV/);
    expect(ged).toMatch(/1 EVEN Teacher/);                              // Zoe's own facts stay
    expect(w.evidence.images.map((i) => i.key)).toEqual(["k9"]);        // not his records', nor the whole page with his on it
    expect(ged).toMatch(/3 PAGE page 3\n2 SOUR/);                       // the shared record: source and page only
    expect(ged).toMatch(/4 TEXT Ion alone/);
    const back = parseGedcom(ged);
    expect(back.people).toHaveLength(4);
    expect(back.families).toHaveLength(2);
    expect(back.people.find((p) => p.name === "Living")).toMatchObject({ sex: "U", events: [] });
  });
  it("left out: neither he nor his links", () => {
    const { ged } = write("omit");
    expect(ged).not.toMatch(SECRET);
    expect(ged).not.toMatch(/LIVING/i);
    expect(ged.match(/ INDI$/gm)).toHaveLength(3);
    for (const m of ged.matchAll(/^[1-9] \w+ (@\w+@)$/gm)) expect(ged).toContain(`0 ${m[1]} `);
  });
  it("in full: everything, as before; the project itself is never changed", () => {
    const p = tree(), before = JSON.stringify(p), e = evidence();
    expect(write("full").ged).toMatch(/Radu \/Pop\//);
    withholdLiving({ people: p.people, families: p.families, evidence: e }, ["radu"], "living");
    expect(JSON.stringify(p)).toBe(before);
    expect(e).toEqual(evidence());
  });
  it("a neutral id never meets a real one", () => {
    const people = [{ id: "living1", name: "Ion", death: { year: 1900 } }, { id: "r", name: "Radu", birth: { year: 2001 } }];
    expect(withholdLiving({ people }, ["r"]).people.map((p) => p.id)).toEqual(["living1", "living2"]);
  });
});

describe("the export dialog", () => {
  const open = (props = {}) => {
    const p = tree(), onDownload = vi.fn(), onDone = vi.fn(), onNotLiving = vi.fn();
    render(<GedcomExport people={p.people} families={p.families} sources={[src]} baseName="t" onDownload={onDownload} onDone={onDone} onNotLiving={onNotLiving} onClose={() => {}} {...props} />);
    return { onDownload, onDone, onNotLiving };
  };
  const export_ = async (o) => { const b = screen.getByRole("button", { name: "Export" }); await waitFor(() => expect(b.disabled).toBe(false)); fireEvent.click(b); await waitFor(() => expect(o.onDownload).toHaveBeenCalled()); return o.onDownload.mock.calls[0][0].text(); };
  it("lists the living and writes them as “Living” unless another choice is made", async () => {
    const o = open({ toJoin: 2 });
    const box = within(screen.getByTestId("gedcom-living"));
    expect(box.getByText("1 living person")).toBeTruthy();
    expect(box.getByLabelText(/As “Living”/).checked).toBe(true);
    expect(box.getByText(/are not searched/)).toBeTruthy();
    expect(screen.getByTestId("gedcom-to-join").textContent).toMatch(/2 couples have a marriage/);
    fireEvent.click(box.getByRole("button", { name: "Radu Pop is not living" }));
    expect(o.onNotLiving).toHaveBeenCalledWith("radu");
    expect(await export_(o)).not.toMatch(SECRET);
    expect(o.onDone.mock.calls[0][0]).toMatch(/1 living person as “Living”/);
  });
  it("in full only when asked", async () => {
    const o = open();
    fireEvent.click(screen.getByLabelText("In full"));
    expect(await export_(o)).toMatch(/Radu/);
  });
});
