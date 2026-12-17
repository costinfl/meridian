import { describe, it, expect } from "vitest";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, recordsOfPage, currentRegionsOf, latestRegion, fuzzyDate } from "../evidence/index.js";
import { adjustBox } from "../components/evidence/RegionOverlay.jsx";
import { personRecordsFor } from "../conclusions/personRecords.js";
import { buildDocuments } from "../search/documents.js";
import { changedRegions } from "../search/indexer.js";
import { markOf } from "../evidence/index.js";
import { recordEntriesFor } from "../context/recordMarks.js";
import { provenanceOf } from "../conclusions/factEvidence.js";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import RecordRow from "../components/RecordRow.jsx";

// Correct a record's box (reviewer's choices, 2026-12-17)
async function fixture() {
  const library = createEvidenceLibrary(freshStorage());
  const copy = (await library.copies.registerFile(new TextEncoder().encode("b"), { storage: { mode: "blob", blobKey: "k" } })).copy;
  const { page, wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, label: "1", width: 1000, height: 1400 });
  const box = await library.pages.addRegion({ pageId: page.id, parentRegionId: wholePageRegion.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.3 }, kind: "block", label: "Entry 1" });
  const run = await library.runs.startRun({ processor: "manual" });
  const rec = await library.records.createRecord({ kind: "baptism", regionIds: [box.id], runId: run.id, event: fuzzyDate({ year: 1850, calendar: "julian" }),
    personas: [{ nameAsWritten: "Ion", role: "child" }] });
  return { library, copy, page, wholePageRegion, box, rec };
}

describe("adjustBox: a handle moves its edges only, the box moves whole", () => {
  const b = { x0: 0.2, y0: 0.2, x1: 0.6, y1: 0.5 };
  it("edges and corners, kept inside the page and at least 1% apart", () => {
    expect(adjustBox(b, "s", { x: 0.4, y: 0.5 }, { x: 0.9, y: 0.7 })).toEqual({ x0: 0.2, y0: 0.2, x1: 0.6, y1: 0.7 });
    expect(adjustBox(b, "nw", { x: 0.2, y: 0.2 }, { x: 0.1, y: 0.05 })).toEqual({ x0: 0.1, y0: 0.05, x1: 0.6, y1: 0.5 });
    expect(adjustBox(b, "e", { x: 0.6, y: 0.3 }, { x: 1.4, y: 0.3 }).x1).toBe(1);
    expect(adjustBox(b, "w", { x: 0.2, y: 0.3 }, { x: 0.9, y: 0.3 }).x0).toBeCloseTo(0.59, 5);   // stops 1% before the other edge
  });
  it("move keeps the size, clamped to the page", () => {
    expect(adjustBox(b, "move", { x: 0.3, y: 0.3 }, { x: 0.4, y: 0.35 })).toEqual({ x0: 0.3, y0: 0.25, x1: 0.7, y1: 0.55 });
    expect(adjustBox(b, "move", { x: 0.3, y: 0.3 }, { x: 0.9, y: 0.95 })).toEqual({ x0: 0.6, y0: 0.7, x1: 1, y1: 1 });
  });
});

describe("latestRegion: the newest version and the earlier ones", () => {
  it("follows the chain from any version", () => {
    const m = new Map([["a", { id: "a" }], ["b", { id: "b", supersedesId: "a" }], ["c", { id: "c", supersedesId: "b" }], ["x", { id: "x" }]]);
    expect(latestRegion(m, "a").region.id).toBe("c");
    expect(latestRegion(m, "a").history.map((r) => r.id)).toEqual(["a", "b"]);
    expect(latestRegion(m, "c").history.map((r) => r.id)).toEqual(["a", "b"]);
    expect(latestRegion(m, "x")).toEqual({ region: { id: "x" }, history: [] });
    expect(latestRegion(m, "nope")).toEqual({ region: null, history: [] });
  });
});

describe("a corrected box is followed everywhere; the old one is kept", () => {
  it("recordsOfPage shows the newest box and its history; the record still cites the old one", async () => {
    const { library, page, box, rec } = await fixture();
    const fixed = await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.45 } });
    const [item] = await recordsOfPage(library, page.id);
    expect(item).toMatchObject({ regionId: fixed.id, region: { box: { y1: 0.45 } }, readRegionId: box.id, readRegion: { id: box.id } });
    expect(item.history.map((r) => r.id)).toEqual([box.id]);
    expect((await library.records.getRecord(rec.record.id)).regionIds).toEqual([box.id]);
    expect((await currentRegionsOf(library, page.id)).map((r) => r.id)).not.toContain(box.id);
  });

  it("a person's record opens on the newest box; a search hit shows it; a correction re-does the old box's document", async () => {
    const { library, box, rec } = await fixture();
    const before = await library.searchIndex.snapshot();
    const seen = markOf(before);
    const fixed = await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.45 } });
    const again = await library.pages.correctRegion(fixed.id, { label: "Baptism of Ion" });
    const snap = await library.searchIndex.snapshot();
    const project = { people: [{ id: "i1" }], personaLinks: [{ id: "l", personId: "i1", personaId: rec.personas[0].id, status: "accepted" }] };
    expect(personRecordsFor(snap, project, ["i1"]).i1.list[0].open.regionId).toBe(again.id);
    const doc = (await buildDocuments(snap)).find((d) => d.id === box.id);
    expect(doc).toMatchObject({ box: { y1: 0.45 }, regionLabel: "Baptism of Ion" });
    expect(changedRegions(snap, seen).regionIds).toEqual(expect.arrayContaining([box.id, fixed.id, again.id]));
  });

  it("a record carried in a bundle brings its box's newer versions", async () => {
    const { library, box, rec } = await fixture();
    const fixed = await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.45 } });
    const data = await library.bundle.collect({ personaIds: [rec.personas[0].id] });
    expect(data.regions.map((r) => r.id)).toEqual(expect.arrayContaining([box.id, fixed.id]));
  });
});

describe("box corrected, said where the record is shown (PR #40 review, b)", () => {
  it("a person's and a place's record rows, and a fact's evidence (the newest box, the citation unchanged)", async () => {
    const { library, box, rec } = await fixture();
    const run = await library.runs.startRun({ processor: "manual" });
    const a = await library.assertions.propose({ subjectType: "record", subjectId: rec.record.id, property: "event.place", originalValue: "Craiova", runId: run.id, citation: { regionId: box.id } });
    const project = { people: [{ id: "i1" }], personaLinks: [{ id: "l", personId: "i1", personaId: rec.personas[0].id, status: "accepted" }] };
    expect(personRecordsFor(await library.searchIndex.snapshot(), project, ["i1"]).i1.list[0].boxCorrected).toBe(false);
    const fixed = await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.45 } });
    const snap = await library.searchIndex.snapshot();
    const entry = personRecordsFor(snap, project, ["i1"]).i1.list[0];
    expect(entry).toMatchObject({ boxCorrected: true, open: { regionId: fixed.id } });
    expect(recordEntriesFor(snap, [rec.record.id])[0]).toMatchObject({ boxCorrected: true, open: { regionId: fixed.id } });
    const prov = await provenanceOf(library, await library.assertions.get(a.id));
    expect(prov.region.id).toBe(fixed.id);
    expect(prov.assertion.citation.regionId).toBe(box.id);
    // the row says so, with a link to the page
    const opened = [];
    render(<RecordRow r={{ ...entry, used: [] }} onOpenPage={(o) => opened.push(o)} />);
    expect(screen.getByTestId("records-box-corrected").textContent).toBe("box corrected on the page since it was readSee it on the page");
    fireEvent.click(screen.getByRole("button", { name: "See it on the page" }));
    expect(opened).toEqual([entry.open]);
    cleanup();
  });
});

describe("withdraw a box drawn by mistake", () => {
  it("only when nothing cites it; kept in the history, no longer current; not corrected after", async () => {
    const { library, page, wholePageRegion, box } = await fixture();
    expect(await library.pages.whyNotWithdraw(box.id)).toBe("records were read from this box");
    await expect(library.pages.withdrawRegion(box.id)).rejects.toThrow(/records were read/);
    expect(await library.pages.whyNotWithdraw(wholePageRegion.id)).toMatch(/whole page/);
    const stray = await library.pages.addRegion({ pageId: page.id, parentRegionId: wholePageRegion.id, box: { x0: 0.5, y0: 0.6, x1: 0.7, y1: 0.7 }, kind: "block", label: "Entry 2" });
    const moved = await library.pages.correctRegion(stray.id, { box: { x0: 0.5, y0: 0.6, x1: 0.8, y1: 0.7 } });
    expect(await library.pages.whyNotWithdraw(stray.id)).toBeNull();
    const gone = await library.pages.withdrawRegion(stray.id);   // from any version: the newest is withdrawn
    expect(gone).toMatchObject({ withdrawn: true, supersedesId: moved.id });
    expect((await currentRegionsOf(library, page.id)).map((r) => r.id)).toEqual([wholePageRegion.id, box.id]);
    expect((await library.pages.listCurrentRegions(page.id)).some((r) => r.id === gone.id)).toBe(false);
    expect((await library.pages.regionHistory(stray.id)).map((r) => r.id)).toEqual([stray.id, moved.id, gone.id]);
    await expect(library.pages.correctRegion(gone.id, { label: "x" })).rejects.toThrow(/withdrawn/);
    expect(await library.pages.whyNotWithdraw(gone.id)).toMatch(/withdrawn already/);
  });
});

// Record boxes follow a corrected box (reviewer's choices, 2026-12-17)
describe("record boxes follow a corrected box", () => {
  const from = { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.3 };
  it("followBox: a move moves, a resize stretches; always inside", async () => {
    const { followBox, unionBox, boxContains } = await import("../evidence/index.js");
    const inner = { x0: 0.2, y0: 0.15, x1: 0.4, y1: 0.25 };
    const moved = followBox(inner, from, { x0: 0.2, y0: 0.3, x1: 0.6, y1: 0.5 });
    for (const [k, v] of Object.entries({ x0: 0.3, y0: 0.35, x1: 0.5, y1: 0.45 })) expect(moved[k]).toBeCloseTo(v, 9);
    const tall = followBox(inner, from, { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.5 });
    for (const [k, v] of Object.entries({ x0: 0.2, y0: 0.2, x1: 0.4, y1: 0.4 })) expect(tall[k]).toBeCloseTo(v, 9);
    const to = { x0: 0.3, y0: 0.3, x1: 0.31, y1: 0.31 };
    expect(boxContains(to, followBox({ x0: 0, y0: 0, x1: 1, y1: 1 }, from, to))).toBe(true);
    expect(unionBox(from, { x0: 0.05, y0: 0.2, x1: 0.4, y1: 1.2 })).toEqual({ x0: 0.05, y0: 0.1, x1: 0.5, y1: 1 });
  });

  async function nested() {
    const f = await fixture();
    const child = await f.library.pages.addRegion({ pageId: f.page.id, parentRegionId: f.box.id, box: { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.28 }, kind: "block", label: "baptism record" });
    return { ...f, child };
  }
  it("a record box is checked against its drawn box as it is now, and then names that version", async () => {
    const { library, box, child } = await nested();
    const bigger = await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.5 } });
    const grown = await library.pages.correctRegion(child.id, { box: { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.45 } });
    expect(grown.parentRegionId).toBe(bigger.id);
    await expect(library.pages.correctRegion(grown.id, { box: { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.6 } })).rejects.toThrow(/inside its parent/);
  });
  it("innerBoxes: current, not withdrawn, inside any version", async () => {
    const { library, page, box, child } = await nested();
    const stray = await library.pages.addRegion({ pageId: page.id, parentRegionId: box.id, box: { x0: 0.6, y0: 0.2, x1: 0.7, y1: 0.25 }, kind: "block", label: "stray" });
    const bigger = await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.5 } });
    const moved = await library.pages.correctRegion(child.id, { box: { x0: 0.2, y0: 0.3, x1: 0.8, y1: 0.45 } });
    await library.pages.withdrawRegion(stray.id);
    expect((await library.pages.innerBoxes(bigger.id)).map((r) => r.id)).toEqual([moved.id]);
    expect((await library.pages.innerBoxes(box.id)).map((r) => r.id)).toEqual([moved.id]);
  });
  it("correctRegions: in order, all or none", async () => {
    const { library, page, box, child } = await nested();
    const before = (await library.pages.listRegions(page.id)).length;
    await expect(library.pages.correctRegions([
      { regionId: box.id, changes: { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.5 } } },
      { regionId: child.id, changes: { box: { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.7 } } },   // outside even the new box
    ])).rejects.toThrow(/inside its parent/);
    expect((await library.pages.listRegions(page.id)).length).toBe(before);
    const [p, c] = await library.pages.correctRegions([
      { regionId: box.id, changes: { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.7 } } },
      { regionId: child.id, changes: { box: { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.65 } } },
    ]);
    expect(c.parentRegionId).toBe(p.id);
  });
});
