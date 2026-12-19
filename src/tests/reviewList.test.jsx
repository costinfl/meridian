import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { fakeFile, memoryDeviceStorage, fixtureBytes } from "./ingestHelpers.js";
import { createEvidenceLibrary, toEvidence, writeRecords, recordsToReview, orderForReview, fuzzyDate } from "../evidence/index.js";
import ReviewSection, { reviewSkips } from "../components/evidence/ReviewSection.jsx";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import { openReview } from "./workspaceHelpers.js";

// Records to review (reviewer's choices, 2026-12-17)
const DEATH = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "extraction", "death-1866.json"), "utf8"));

let storage, library;
beforeEach(() => {
  storage = memoryDeviceStorage(freshStorage()); library = createEvidenceLibrary(storage);
  globalThis.URL.createObjectURL = vi.fn(() => "blob:page");
  globalThis.URL.revokeObjectURL = vi.fn();
  reviewSkips.clear();
});
afterEach(() => cleanup());

/** A copy with one page and an entry box; `kind` "ai" writes the 1866 death record as proposals, "manual" a confirmed baptism. */
async function pageWith(name, kind) {
  const copy = (await library.copies.registerFile(new TextEncoder().encode(name), { fileName: name, storage: { mode: "blob", blobKey: name } })).copy;
  const { page, wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: 1000, height: 1400 });
  const box = await library.pages.addRegion({ pageId: page.id, parentRegionId: wholePageRegion.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 1" });
  if (kind === "ai") {
    const run = await library.runs.startRun({ processor: "llm-extraction" });
    await writeRecords({ library, runId: run.id, regionId: box.id, records: toEvidence(DEATH), addAssertion: (i) => library.assertions.propose(i) });
  } else {
    const run = await library.runs.startRun({ processor: "manual" });
    await library.records.createRecord({ kind: "baptism", regionIds: [box.id], runId: run.id, event: fuzzyDate({ year: 1850, calendar: "julian" }), personas: [{ nameAsWritten: "Ion", role: "child" }] });
  }
  return { copy, page, box };
}

describe("recordsToReview and orderForReview", () => {
  it("only records with proposed values: kind, date, place, main person, who proposed, the newest box", async () => {
    const a = await pageWith("a.png", "ai");
    await pageWith("b.png", "manual");
    const list = await recordsToReview(library);
    expect(list).toHaveLength(1);
    const [r] = list;
    expect(r).toMatchObject({ kind: "death", person: "Șfatu Loti", proposers: ["llm-extraction"], copy: { id: a.copy.id }, page: { id: a.page.id } });
    expect(r.date).toBe("1866-03-26");
    expect(r.dateAsWritten).toMatch(/Martie/);
    expect(r.place).toMatch(/^Craiova/);
    expect(r.proposed).toBe(r.item.counts.proposed);
    expect(r.proposed).toBeGreaterThan(10);
    // the record's own box (inside the entry box); after a correction, the newest one
    const fixed = await library.pages.correctRegion(r.regionId, { box: { ...r.box, y1: Math.min(0.4, r.box.y1 + 0.01) } });
    const [again] = await recordsToReview(library);
    expect(again.regionId).toBe(fixed.id);
    expect(again.box).toEqual(fixed.box);
  });

  it("filters, both orders, skipped at the end in the order skipped", () => {
    const row = (id, createdAt, kind = "death", copy = "c1", proposers = ["llm-extraction"]) => ({ id, createdAt, kind, copy: { id: copy }, proposers });
    const list = [row("b", "2026-02"), row("a", "2026-01", "baptism", "c2"), row("c", "2026-03", "death", "c1", ["tesseract"])];
    const ids = (o) => orderForReview(list, o).map((r) => r.id);
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(ids({ sort: "newest" })).toEqual(["c", "b", "a"]);
    expect(ids({ kind: "death" })).toEqual(["b", "c"]);
    expect(ids({ documentId: "c2" })).toEqual(["a"]);
    expect(ids({ proposer: "tesseract" })).toEqual(["c"]);
    expect(ids({ skipped: ["b", "a"] })).toEqual(["c", "b", "a"]);
  });
});

describe("the To review section", () => {
  it("cards with the count; filter by kind; skip for now; confirm all; open the page; empty at the end", async () => {
    const a = await pageWith("a.png", "ai");
    const b = await pageWith("b.png", "ai");
    const opened = [], counts = [];
    render(<ReviewSection library={library} onOpen={(o) => opened.push(o)} onCount={(n) => counts.push(n)} />);
    await waitFor(() => expect(screen.getAllByTestId("review-card")).toHaveLength(2));
    expect(counts.at(-1)).toBe(2);
    const n = (await recordsToReview(library))[0].proposed;
    expect(screen.getByTestId("review-count").textContent).toBe(`2 records, ${2 * n} proposed values`);
    const first = screen.getAllByTestId("review-card")[0];
    expect(first.textContent).toMatch(/^death · 1866-03-26 · Craiova.*Șfatu Loti.*a\.png · page 1.*proposed · AI/);

    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "death" } });
    expect(screen.getAllByTestId("review-card")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Document"), { target: { value: b.copy.id } });
    expect(screen.getAllByTestId("review-card")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Document"), { target: { value: "" } });

    // skip the first: it goes last, marked
    fireEvent.click(within(screen.getAllByTestId("review-card")[0]).getByRole("button", { name: "Skip for now" }));
    let cards = screen.getAllByTestId("review-card");
    expect(cards[0].textContent).toMatch(/b\.png/);
    expect(cards[1].textContent).toMatch(/a\.png.*skipped for now/);
    expect(reviewSkips.get()).toHaveLength(1);

    // open the page
    fireEvent.click(within(cards[0]).getByRole("button", { name: "Open the page" }));
    const [rb] = (await recordsToReview(library)).filter((r) => r.copy.id === b.copy.id);
    expect(opened).toEqual([{ copyId: b.copy.id, pageId: b.page.id, regionId: rb.regionId }]);

    // confirm all on the first card: it leaves the list
    // asked first (PR #42 review, b): Cancel decides nothing; then yes
    fireEvent.click(within(cards[0]).getByRole("button", { name: `Confirm all ${n} proposed values of this record…` }));
    const ask = within(cards[0]).getByTestId("confirm-all-ask");
    expect(ask.textContent).toBe(`Confirm all ${n} values of the death record of Șfatu Loti? Check them against the crop first; Open the page to see each one.Confirm all ${n}Cancel`);
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(within(cards[0]).queryByTestId("confirm-all-ask")).toBeNull();
    expect((await recordsToReview(library)).length).toBe(2);
    fireEvent.click(within(cards[0]).getByRole("button", { name: `Confirm all ${n} proposed values of this record…` }));
    fireEvent.click(within(within(cards[0]).getByTestId("confirm-all-ask")).getByRole("button", { name: `Confirm all ${n} proposed values of this record` }));
    await waitFor(() => expect(screen.getAllByTestId("review-card")).toHaveLength(1));
    expect(screen.getByTestId("review-status").textContent).toBe(`Confirmed ${n} values.`);
    cards = screen.getAllByTestId("review-card");
    fireEvent.click(screen.getByRole("button", { name: "Show skipped in order again" }));
    expect(screen.getAllByTestId("review-card")[0].textContent).not.toMatch(/skipped for now/);
    fireEvent.click(within(screen.getAllByTestId("review-card")[0]).getByRole("button", { name: `Confirm all ${n} proposed values of this record…` }));
    fireEvent.click(within(screen.getByTestId("confirm-all-ask")).getByRole("button", { name: `Confirm all ${n} proposed values of this record` }));
    await waitFor(() => expect(screen.getByTestId("review-empty").textContent).toBe("Nothing waits for review: every value read from your documents has been confirmed or rejected."));
    expect(counts.at(-1)).toBe(0);
    expect(a).toBeTruthy();
  });
});

describe("Next record to review, in the page workspace", () => {
  function services() {
    const engines = { imageSize: async () => ({ width: 1000, height: 1400 }), docxText: async () => "", openPdf: async () => { throw new Error("no PDF"); } };
    const ocr = { reset() {}, async terminate() {}, async recognize() { return { text: "Actu de încetare din viață", confidence: 80, words: [], raw: "{}" }; } };
    return async () => ({ engines, ocr });
  }
  const status = (re) => waitFor(() => expect(screen.getByTestId("documents-status").textContent).toMatch(re), { timeout: 4000 });
  it("after a record's last proposed value is decided, it opens the next record, in another document", async () => {
    render(<DocumentsSection storage={storage} library={library} services={services()} />);
    const input = screen.getByTestId("doc-files");
    const png = fixtureBytes("scan.png");
    const other = new Uint8Array([...png, 0]);   // another file (a different hash)
    Object.defineProperty(input, "files", { value: [fakeFile("a.png", png), fakeFile("b.png", other)], configurable: true });
    fireEvent.change(input);
    await status(/Added: 2 new/);
    fireEvent.click(screen.getByRole("button", { name: "Read 2 unread" }));
    await status(/^Read 2 pages\.$/);
    // an AI-read record on each document's page
    for (const copy of await library.copies.listCurrent()) {
      const page = (await library.pages.listPages(copy.id))[0];
      const whole = await library.pages.wholePageRegion(page.id);
      const box = await library.pages.addRegion({ pageId: page.id, parentRegionId: whole.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 1" });
      const run = await library.runs.startRun({ processor: "llm-extraction" });
      await writeRecords({ library, runId: run.id, regionId: box.id, records: toEvidence(DEATH), addAssertion: (i) => library.assertions.propose(i) });
    }
    const dialog = await openReview("a.png");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Records" }));
    const confirm = await within(dialog).findByRole("button", { name: /^Confirm all \d+ proposed values of this record$/ }, { timeout: 4000 });
    expect(within(dialog).queryByTestId("next-review")).toBeNull();
    fireEvent.click(confirm);
    await waitFor(() => expect(within(dialog).getByTestId("next-review").textContent).toBe("All values of this death record are decided.Next record to review"), { timeout: 4000 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Next record to review" }));
    await waitFor(() => expect(screen.getByTestId("text-review").textContent).toMatch(/Review text — b\.png/));
    const next = screen.getByTestId("text-review");
    await waitFor(() => expect(within(next).getByRole("tab", { name: "Records" }).getAttribute("aria-selected")).toBe("true"));
    await within(next).findByRole("button", { name: /^Confirm all \d+ proposed values of this record$/ }, { timeout: 4000 });
    await waitFor(() => expect(next.textContent).toMatch(/Working on: death record/));   // its box selected (the list settles)
    // and the last one: nothing else
    fireEvent.click(within(next).getByRole("button", { name: /^Confirm all \d+ proposed values of this record$/ }));
    await waitFor(() => expect(within(next).getByTestId("records-status").textContent).toMatch(/^Confirmed \d+ values\.$/), { timeout: 10000 });
    fireEvent.click(await within(next).findByRole("button", { name: "Next record to review" }, { timeout: 10000 }));
    await waitFor(() => expect(within(next).getByTestId("records-status").textContent).toBe("Nothing else waits for review."));
  }, 30000);

  it("a long list shows 20 records at a time, with Show more (large-library performance, 2026-12-19)", async () => {
    const { box } = await pageWith("a.png", "ai");
    const run = await library.runs.startRun({ processor: "llm-extraction" });
    for (let i = 0; i < 21; i++) await writeRecords({ library, runId: run.id, regionId: box.id, records: toEvidence(DEATH), addAssertion: (x) => library.assertions.propose(x) });
    const total = (await recordsToReview(library)).length;
    expect(total).toBe(22);
    render(<ReviewSection library={library} onOpen={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId("review-card")).toHaveLength(20));
    expect(screen.getByTestId("review-more").textContent).toBe("Show more (2)");
    fireEvent.click(screen.getByTestId("review-more"));
    expect(screen.getAllByTestId("review-card")).toHaveLength(22);
    expect(screen.queryByTestId("review-more")).toBeNull();
  });
});
