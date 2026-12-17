import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { fakeFile, memoryDeviceStorage, fixtureBytes } from "./ingestHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import { boxFromDrag } from "../components/evidence/RegionOverlay.jsx";

let storage, library;
beforeEach(() => {
  storage = memoryDeviceStorage(freshStorage()); library = createEvidenceLibrary(storage);
  globalThis.URL.createObjectURL = vi.fn(() => "blob:page");
  globalThis.URL.revokeObjectURL = vi.fn();
});
afterEach(() => cleanup());

function services() {
  const engines = { imageSize: async () => ({ width: 1000, height: 1400 }), docxText: async () => "", openPdf: async () => { throw new Error("no PDF"); } };
  const ocr = { reset() {}, async terminate() {}, async recognize() { return { text: "Actu de încetare din viață", confidence: 80, words: [], raw: "{}" }; } };
  return async () => ({ engines, ocr });
}
const status = (re) => waitFor(() => expect(screen.getByTestId("documents-status").textContent).toMatch(re), { timeout: 4000 });

async function openWorkspace() {
  render(<DocumentsSection storage={storage} library={library} services={services()} />);
  const input = screen.getByTestId("doc-files");
  Object.defineProperty(input, "files", { value: [fakeFile("pag32.png", fixtureBytes("scan.png"))], configurable: true });
  fireEvent.change(input);
  await status(/Added: 1 new/);
  fireEvent.click(screen.getByRole("button", { name: "Read pag32.png" }));
  await status(/^Read 1 pages\.$/);
  fireEvent.click(screen.getByRole("button", { name: "Review text of pag32.png" }));
  const dialog = await screen.findByTestId("text-review");
  await waitFor(() => expect(within(dialog).getByRole("img")).toBeTruthy());
  fireEvent.click(within(dialog).getByRole("tab", { name: "Records" }));
  return dialog;
}

describe("boxFromDrag", () => {
  it("orders the corners, clamps to the page and ignores tiny boxes", () => {
    expect(boxFromDrag({ x: 0.8, y: 0.6 }, { x: 0.2, y: 0.1 })).toEqual({ x0: 0.2, y0: 0.1, x1: 0.8, y1: 0.6 });
    expect(boxFromDrag({ x: -0.2, y: 0.1 }, { x: 0.5, y: 1.3 })).toEqual({ x0: 0, y0: 0.1, x1: 0.5, y1: 1 });
    expect(boxFromDrag({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.6 })).toBeNull();
  });
});

describe("Records tab: draw a region and enter a record by hand (P6.T2)", () => {
  it("draws a region, enters the 1866 death record with a relation, and lists it confirmed", async () => {
    const dialog = await openWorkspace();
    expect(await within(dialog).findByText("No records on this page yet.")).toBeTruthy();

    // draw: the overlay is 1000 x 1400 px on screen
    fireEvent.click(within(dialog).getByRole("button", { name: "Draw entry box" }));
    const overlay = within(dialog).getByTestId("region-overlay");
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1400, right: 1000, bottom: 1400 });
    fireEvent.pointerDown(overlay, { clientX: 80, clientY: 182, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 950, clientY: 1022, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 950, clientY: 1022, pointerId: 1 });
    await waitFor(() => expect(within(dialog).getAllByTestId("region-box")).toHaveLength(1));
    expect(within(dialog).getByText("Entry 1")).toBeTruthy();
    const page = (await library.pages.listPages((await library.copies.listCurrent())[0].id))[0];
    const drawn = (await library.pages.listRegions(page.id)).find((r) => r.kind === "block");
    expect(drawn.box).toEqual({ x0: 0.08, y0: 0.13, x1: 0.95, y1: 0.73 });

    fireEvent.click(await within(dialog).findByRole("button", { name: "New record…" }));
    const form = within(dialog).getByTestId("manual-record-form");
    expect(within(form).getByText(/New record on Entry 1/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Date as written"), { target: { value: "la douădieci și șase ale lunii Martie" } });
    fireEvent.change(within(form).getByLabelText("Day"), { target: { value: "26" } });
    fireEvent.change(within(form).getByLabelText("Month"), { target: { value: "3" } });
    fireEvent.change(within(form).getByLabelText("Year"), { target: { value: "1866" } });
    fireEvent.change(within(form).getByLabelText("Event place"), { target: { value: "Craiova" } });
    fireEvent.change(within(form).getByLabelText("Name as written 1"), { target: { value: "Șfatu Loti" } });
    fireEvent.change(within(form).getByLabelText("Age 1"), { target: { value: "62" } });
    fireEvent.change(within(form).getByLabelText("Name as written 2"), { target: { value: "Alecsandru Drăgoiescu" } });
    fireEvent.change(within(form).getByLabelText("Occupation 2"), { target: { value: "profesoru" } });
    // the relation is suggested from the roles, but only saved when ticked
    const rel = within(form).getByLabelText(/Alecsandru Drăgoiescu — informant for — Șfatu Loti/);
    fireEvent.click(rel);
    fireEvent.change(within(form).getByLabelText(/Words for Alecsandru Drăgoiescu/), { target: { value: "nepotu mortei" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save record" }));

    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toMatch(/Saved: death record with 2 people and \d+ confirmed values/));
    const card = within(dialog).getByTestId("record-card");
    expect(card.textContent).toMatch(/death · 1866-03-26 \(julian\)/);
    expect(card.textContent).toMatch(/informant for.*Șfatu Loti \(“nepotu mortei”\)/);
    expect(within(card).getAllByTestId("assertion-row").every((r) => /confirmed · you/.test(r.textContent))).toBe(true);
  });

  it("shows the validation error and saves nothing when the date is impossible", async () => {
    const dialog = await openWorkspace();
    fireEvent.click(await within(dialog).findByRole("button", { name: "New record…" }));
    const form = within(dialog).getByTestId("manual-record-form");
    expect(within(form).getByText(/New record on the whole page/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Name as written 1"), { target: { value: "Ion" } });
    fireEvent.change(within(form).getByLabelText("Day"), { target: { value: "30" } });
    fireEvent.change(within(form).getByLabelText("Month"), { target: { value: "2" } });
    fireEvent.change(within(form).getByLabelText("Year"), { target: { value: "1866" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save record" }));
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toMatch(/Not saved: .*day out of range/));
    expect(await library.records.recordsByKind("death")).toEqual([]);
  });
});

describe("correct a box (2026-12-17)", () => {
  const drag = (overlay, el, [x0, y0], [x1, y1]) => {
    fireEvent.pointerDown(el, { clientX: x0, clientY: y0, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: x1, clientY: y1, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: x1, clientY: y1, pointerId: 1 });
  };
  it("adjust with the handles, the record follows with its earlier box; rename; entry ↔ stamp; withdraw only a box nothing cites", async () => {
    const dialog = await openWorkspace();
    fireEvent.click(await within(dialog).findByRole("button", { name: "Draw entry box" }, { timeout: 4000 }));
    const overlay = () => { const o = within(dialog).getByTestId("region-overlay"); o.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1400, right: 1000, bottom: 1400 }); return o; };
    drag(overlay(), overlay(), [100, 140], [900, 420]);
    await waitFor(() => expect(within(dialog).getAllByTestId("region-box")).toHaveLength(1));
    fireEvent.click(await within(dialog).findByRole("button", { name: "New record…" }));
    const form = within(dialog).getByTestId("manual-record-form");
    fireEvent.change(within(form).getByLabelText("Name as written 1"), { target: { value: "Ion" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save record" }));
    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toMatch(/^Saved/));
    const tools = () => within(dialog).getByTestId("box-tools");
    await waitFor(() => expect(within(tools()).getByRole("button", { name: "Withdraw box" }).title).toBe("Cannot be withdrawn: records were read from this box"));   // a record was read from it
    expect(within(tools()).getByRole("button", { name: "Withdraw box" }).disabled).toBe(true);

    // adjust: the bottom edge down from y 0.3 to 0.45; the saved outline dashed meanwhile
    fireEvent.click(within(tools()).getByRole("button", { name: "Adjust box" }));
    expect(within(dialog).getByTestId("region-saved")).toBeTruthy();
    drag(overlay(), within(dialog).getByTestId("handle-s"), [500, 420], [500, 630]);
    fireEvent.click(within(tools()).getByRole("button", { name: "Save box" }));
    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toBe("Box corrected. Records read from it now show the new box; the old one is kept."));
    const page = (await library.pages.listPages((await library.copies.listCurrent())[0].id))[0];
    const current = (await library.pages.listCurrentRegions(page.id)).find((r) => r.kind === "block");
    expect(current.box).toEqual({ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.45 });
    const card = within(dialog).getByTestId("record-card");
    await waitFor(() => expect(within(card).getByTestId("box-corrected")).toBeTruthy());
    fireEvent.click(within(card).getByRole("button", { name: "Earlier boxes (1)" }));
    await waitFor(() => expect(within(dialog).getAllByTestId("region-ghost")).toHaveLength(1));

    // rename, then a stamp (its name kept after the prefix), then an entry again
    fireEvent.click(within(tools()).getByRole("button", { name: "Rename…" }));
    fireEvent.change(within(tools()).getByLabelText("Box name"), { target: { value: "Baptism of Ion" } });
    fireEvent.click(within(tools()).getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toBe("Renamed: Baptism of Ion."));
    fireEvent.click(within(tools()).getByRole("button", { name: "Make it a stamp / margin note" }));
    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toBe("Now a stamp / margin note."));
    expect((await library.pages.listCurrentRegions(page.id)).find((r) => r.kind !== "page")).toMatchObject({ kind: "other", label: "Margin note / stamp Baptism of Ion" });
    fireEvent.click(within(tools()).getByRole("button", { name: "Make it an entry" }));
    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toBe("Now an entry."));
    expect((await library.pages.listCurrentRegions(page.id)).find((r) => r.kind !== "page")).toMatchObject({ kind: "block", label: "Baptism of Ion" });

    // a box drawn by mistake: withdrawn
    fireEvent.click(within(dialog).getByRole("button", { name: "Draw entry box" }));
    drag(overlay(), overlay(), [100, 900], [400, 1100]);
    await waitFor(() => expect(within(dialog).getAllByTestId("region-box")).toHaveLength(2));
    await waitFor(() => expect(within(tools()).getByRole("button", { name: "Withdraw box" }).disabled).toBe(false));
    fireEvent.click(within(tools()).getByRole("button", { name: "Withdraw box" }));
    await waitFor(() => expect(within(dialog).getByTestId("records-status").textContent).toBe("Withdrawn: Entry 2 is no longer shown (it is kept in the history)."));
    expect(within(dialog).getAllByTestId("region-box")).toHaveLength(1);
  }, 30000);
});

describe("record boxes follow a corrected box (2026-12-17)", () => {
  const drag = (overlay, el, [x0, y0], [x1, y1]) => {
    fireEvent.pointerDown(el, { clientX: x0, clientY: y0, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: x1, clientY: y1, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: x1, clientY: y1, pointerId: 1 });
  };
  it("a cut is said before saving; the record box moves along when asked; a record box beyond its box grows that box", async () => {
    const dialog = await openWorkspace();
    fireEvent.click(await within(dialog).findByRole("button", { name: "Draw entry box" }, { timeout: 4000 }));
    const overlay = () => { const o = within(dialog).getByTestId("region-overlay"); o.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1400, right: 1000, bottom: 1400 }); return o; };
    drag(overlay(), overlay(), [100, 140], [900, 420]);   // Entry 1: y 0.1 - 0.3
    await waitFor(() => expect(within(dialog).getAllByTestId("region-box")).toHaveLength(1));
    // a record box inside it, as the AI writes one
    const page = (await library.pages.listPages((await library.copies.listCurrent())[0].id))[0];
    const entry = (await library.pages.listCurrentRegions(page.id)).find((r) => r.label === "Entry 1");
    const child = await library.pages.addRegion({ pageId: page.id, parentRegionId: entry.id, box: { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.28 }, kind: "block", label: "baptism record" });
    const run = await library.runs.startRun({ processor: "manual" });
    await library.records.createRecord({ kind: "baptism", regionIds: [child.id], runId: run.id, personas: [{ nameAsWritten: "Ion", role: "child" }] });
    fireEvent.click(within(dialog).getByRole("button", { name: "Draw entry box" }));
    drag(overlay(), overlay(), [100, 900], [400, 1100]);   // (reloads the boxes)
    await waitFor(() => expect(within(dialog).getAllByTestId("region-box")).toHaveLength(3));
    const boxEl = (title) => within(dialog).getAllByTestId("region-box").find((b) => b.title === title || b.title.startsWith(`${title}: `));
    fireEvent.pointerDown(boxEl("Entry 1"));
    const tools = () => within(dialog).getByTestId("box-tools");
    const status = () => within(dialog).getByTestId("records-status").textContent;
    const count = async () => (await library.pages.listRegions(page.id)).length;
    const before = await count();

    try { sessionStorage.clear(); } catch { /* none */ }
    // shrink it through the record box: outlined while adjusting (PR #41 review, a), said, nothing saved; keep adjusting
    fireEvent.click(await within(tools()).findByRole("button", { name: "Adjust box" }));
    await waitFor(() => expect(boxEl("baptism record").dataset.inner).toBe("inside"));
    drag(overlay(), within(dialog).getByTestId("handle-s"), [500, 420], [500, 300]);
    expect(boxEl("baptism record").dataset.inner).toBe("cut");
    expect(boxEl("baptism record").title).toBe("baptism record: the new box cuts through it");
    fireEvent.click(within(tools()).getByRole("button", { name: "Save box" }));
    await waitFor(() => expect(within(dialog).getByTestId("cut-warning").textContent).toBe("The new box cuts through the box of: baptism record (Ion)."));
    expect(await count()).toBe(before);
    fireEvent.click(within(tools()).getByRole("button", { name: "Keep adjusting" }));
    expect(within(dialog).queryByTestId("cut-warning")).toBeNull();
    // taller instead: saved, then offered to move the record box along
    drag(overlay(), within(dialog).getByTestId("handle-s"), [500, 300], [500, 630]);
    fireEvent.click(within(tools()).getByRole("button", { name: "Save box" }));
    await waitFor(() => expect(within(dialog).getByTestId("follow-offer").textContent).toBe("The record box inside it stays where it was.Move the record box inside tooLeave them"));
    expect(within(dialog).queryByTestId("reread-offer")).toBeNull();   // nothing here was read by the AI
    fireEvent.click(within(dialog).getByRole("button", { name: "Move the record box inside too" }));
    await waitFor(() => expect(status()).toBe("Moved 1 record box with the box."));
    expect(within(dialog).queryByTestId("after-correction")).toBeNull();
    const now = await library.pages.listCurrentRegions(page.id);
    const moved = now.find((r) => r.label === "baptism record"), entry2 = now.find((r) => r.label === "Entry 1");
    expect(moved.supersedesId).toBe(child.id);
    expect(moved.parentRegionId).toBe(entry2.id);
    expect(moved.box.y0).toBeCloseTo(0.1 + 0.02 * 1.75, 6);
    expect(moved.box.y1).toBeCloseTo(0.1 + 0.18 * 1.75, 6);

    // remembered for the session (PR #41 review, b): the next correction moves it along without asking
    fireEvent.click(within(tools()).getByRole("button", { name: "Adjust box" }));
    drag(overlay(), within(dialog).getByTestId("handle-n"), [500, 140], [500, 70]);   // the top edge up to 0.05
    fireEvent.click(within(tools()).getByRole("button", { name: "Save box" }));
    await waitFor(() => expect(status()).toBe("Box corrected. Records read from it now show the new box; the old one is kept. Its record box moved with it."));
    expect(within(dialog).getByTestId("follow-remembered").textContent).toBe("The record box inside moved with it, as you chose earlier.Ask each time");
    expect(within(dialog).queryByTestId("follow-offer")).toBeNull();
    const again = (await library.pages.listCurrentRegions(page.id)).find((r) => r.label === "baptism record");
    expect(again.supersedesId).toBe(moved.id);
    expect(again.box.y0).toBeCloseTo(0.05 + (moved.box.y0 - 0.1) * (0.4 / 0.35), 6);
    fireEvent.click(within(dialog).getByRole("button", { name: "Ask each time" }));
    await waitFor(() => expect(status()).toBe("Record boxes will be offered to move again, each time."));
    expect(sessionStorage.getItem("meridian.moveRecordBoxes")).toBeNull();

    // the record box beyond its entry box: said; grow the entry box to fit and save
    fireEvent.pointerDown(boxEl("baptism record"));
    fireEvent.click(await within(tools()).findByRole("button", { name: "Adjust box" }));
    drag(overlay(), within(dialog).getByTestId("handle-s"), [500, 1400 * again.box.y1], [500, 840]);
    fireEvent.click(within(tools()).getByRole("button", { name: "Save box" }));
    await waitFor(() => expect(within(dialog).getByTestId("outside-warning").textContent).toBe("The record box goes outside Entry 1."));
    fireEvent.click(within(tools()).getByRole("button", { name: "Grow Entry 1 to fit and save" }));
    await waitFor(() => expect(status()).toBe("Box corrected; Entry 1 grew to fit it (the old ones are kept)."));
    const last = await library.pages.listCurrentRegions(page.id);
    expect(last.find((r) => r.label === "baptism record").box.y1).toBeCloseTo(0.6, 6);
    expect(last.find((r) => r.label === "Entry 1").box).toMatchObject({ x0: 0.1, y0: 0.05, y1: 0.6 });
  }, 30000);
});

describe("the workspace inside the Evidence page", () => {
  it("replaces the document list and returns with ← Documents", async () => {
    render(<DocumentsSection storage={storage} library={library} services={services()} inlineWorkspace />);
    const input = screen.getByTestId("doc-files");
    Object.defineProperty(input, "files", { value: [fakeFile("pag32.png", fixtureBytes("scan.png"))], configurable: true });
    fireEvent.change(input);
    await status(/Added: 1 new/);
    fireEvent.click(screen.getByRole("button", { name: "Read pag32.png" }));
    await status(/^Read 1 pages\.$/);
    fireEvent.click(screen.getByRole("button", { name: "Review text of pag32.png" }));
    const ws = await screen.findByTestId("text-review");
    expect(ws.getAttribute("role")).toBe("region");                                // not a modal dialog
    expect(screen.queryByTestId("copy-list")).toBeNull();
    expect(within(ws).getByRole("button", { name: "Close" }).textContent).toBe("← Documents");
    fireEvent.click(within(ws).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByTestId("copy-list")).toBeTruthy());
  });
});
