import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { fakeFile, memoryDeviceStorage, fixtureBytes } from "./ingestHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import { DoubtfulBadge } from "../components/evidence/SearchSection.jsx";
import { doubtfulCountOf } from "../ingest/pipeline.js";

const WORDS = [["Anulu", 92], ["una", 90], ["mie", 45], ["Lati", 20], ["Catolică", 88]];
const TEXT = WORDS.map(([t]) => t).join(" ");

let storage, library;
beforeEach(() => {
  storage = memoryDeviceStorage(freshStorage()); library = createEvidenceLibrary(storage);
  globalThis.URL.createObjectURL = vi.fn(() => "blob:page");
  globalThis.URL.revokeObjectURL = vi.fn();
  try { localStorage.clear(); } catch { /* none */ }
});
afterEach(() => cleanup());

function services() {
  const engines = { imageSize: async () => ({ width: 1000, height: 1400 }), docxText: async () => "", openPdf: async () => { throw new Error("no PDF"); } };
  const ocr = {
    reset() {}, async terminate() {},
    async recognize() {
      return { text: TEXT, confidence: 67, raw: "{}",
        words: WORDS.map(([text, confidence], i) => ({ text, confidence, bbox: { x0: 100 + i * 150, y0: 200, x1: 220 + i * 150, y1: 260 } })) };
    },
  };
  return async () => ({ engines, ocr });
}
const status = (re) => waitFor(() => expect(screen.getByTestId("documents-status").textContent).toMatch(re), { timeout: 4000 });
const reviewStatus = (re) => waitFor(() => expect(screen.getByTestId("review-status").textContent).toMatch(re), { timeout: 4000 });
const tinted = (el) => within(el).queryAllByTestId("doubtful").map((d) => [d.textContent, d.title.replace(/: click to correct$/, "")]);

async function openReview() {
  render(<DocumentsSection storage={storage} library={library} services={services()} />);
  const input = screen.getByTestId("doc-files");
  Object.defineProperty(input, "files", { value: [fakeFile("pag32.png", fixtureBytes("scan.png"))], configurable: true });
  fireEvent.change(input);
  await status(/Added: 1 new/);
  fireEvent.click(screen.getByRole("button", { name: "Read pag32.png" }));
  await status(/^Read 1 pages\.$/);
  fireEvent.click(screen.getByRole("button", { name: "Review text of pag32.png" }));
  const dialog = await screen.findByTestId("text-review");
  await within(dialog).findByRole("img");
  return dialog;
}

describe("doubtful words in Review text", () => {
  it("tints the words OCR was unsure of in the transcription; hovering one outlines it on the image", async () => {
    const dialog = await openReview();
    fireEvent.click(within(dialog).getByRole("tab", { name: "Transcription (as read)" }));
    const tr = await within(dialog).findByTestId("transcription-text");
    await waitFor(() => expect(tinted(tr)).toEqual([["mie", "OCR confidence 45%"], ["Lati", "OCR confidence 20%"]]));
    expect(tr.textContent).toBe(TEXT);                                                    // the text itself is unchanged
    expect(dialog.textContent).toContain("words OCR was unsure of (2)");
    const lati = within(tr).getAllByTestId("doubtful")[1];
    expect(lati.style.background).toContain("0.34");                                       // under 30%: stronger
    fireEvent.mouseEnter(lati);
    const outline = within(dialog).getByTestId("word-outline");
    expect(parseFloat(outline.style.left)).toBeCloseTo(55, 5);                              // 550 px of 1000
    expect(parseFloat(outline.style.top)).toBeCloseTo((200 / 1400) * 100, 5);
    fireEvent.mouseLeave(lati);
    expect(within(dialog).queryByTestId("word-outline")).toBeNull();

    fireEvent.click(within(dialog).getByLabelText(/Tint doubtful words/));                  // switched off, and remembered
    expect(tinted(tr)).toEqual([]);
    expect(localStorage.getItem("meridian.tintDoubtfulWords")).toBe("0");
  });

  it("tints the same words in the reading; a corrected word loses its tint, the others keep theirs", async () => {
    const dialog = await openReview();
    fireEvent.click(await within(dialog).findByRole("button", { name: "Start reading from transcription" }));
    await reviewStatus(/Reading started/);
    const rd = await within(dialog).findByTestId("reading-text");
    await waitFor(() => expect(tinted(rd)).toEqual([["mie", "OCR confidence 45%"], ["Lati", "OCR confidence 20%"]]));
    fireEvent.click(within(rd).getAllByTestId("doubtful")[1]);                               // click selects the word
    fireEvent.change(within(dialog).getByLabelText("Correct text"), { target: { value: "Șfatu" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
    await reviewStatus(/Correction saved/);
    await waitFor(() => expect(tinted(within(dialog).getByTestId("reading-text"))).toEqual([["mie", "OCR confidence 45%"]]));
    expect(within(dialog).getByTestId("reading-text").textContent).toBe("Anulu una mie Șfatu Catolică");
  });

  it("Documents and Search show how many doubtful words a page still has; correcting one lowers the count", async () => {
    const dialog = await openReview();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    const docBadge = await screen.findByTestId("doubtful-words");
    expect(docBadge.textContent).toBe("2 doubtful words");
    const page = (await library.pages.listPages((await library.copies.listCurrent())[0].id))[0];
    expect(await doubtfulCountOf({ library, page })).toEqual({ count: 2, inReading: false });
    const { unmount } = render(<DoubtfulBadge library={library} pageId={page.id} />);
    expect((await screen.findByTestId("hit-doubtful")).textContent).toBe("2 doubtful words");
    unmount();

    fireEvent.click(docBadge);                                                                // opens the page with the most
    const again = await screen.findByTestId("text-review");
    fireEvent.click(within(again).getByRole("tab", { name: "Modern reading" }));
    fireEvent.click(await within(again).findByRole("button", { name: "Start reading from transcription" }));
    await reviewStatus(/Reading started/);
    const rd = await within(again).findByTestId("reading-text");
    await waitFor(() => expect(within(rd).getAllByTestId("doubtful")).toHaveLength(2));
    fireEvent.click(within(rd).getAllByTestId("doubtful")[0]);
    fireEvent.change(within(again).getByLabelText("Correct text"), { target: { value: "mii" } });
    fireEvent.click(within(again).getByRole("button", { name: "Save correction" }));
    await reviewStatus(/Correction saved/);
    expect(await doubtfulCountOf({ library, page })).toEqual({ count: 1, inReading: true });
    fireEvent.click(within(again).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByTestId("doubtful-words").textContent).toBe("1 doubtful word"));
  });
});
