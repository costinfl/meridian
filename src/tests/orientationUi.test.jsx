import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { fakeFile, memoryDeviceStorage, fixtureBytes } from "./ingestHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import { TurnedPage } from "../components/evidence/TextReview.jsx";
import { turnedCropStyle, PageCrop } from "../components/evidence/AssertionReview.jsx";

const GOOD = "Ștefan Hariton, născut la 1850 în Ploiești, fiul lui Dumitru și al Mariei";

let storage, library;
beforeEach(() => {
  storage = memoryDeviceStorage(freshStorage()); library = createEvidenceLibrary(storage);
  globalThis.URL.createObjectURL = vi.fn(() => "blob:page");
  globalThis.URL.revokeObjectURL = vi.fn();
});
afterEach(() => cleanup());

/** A scan that OCR reads well only when it is turned 90° clockwise. */
function services(calls = []) {
  const engines = {
    imageSize: async () => ({ width: 1000, height: 1400 }), docxText: async () => "", openPdf: async () => { throw new Error("no PDF"); },
    async rotateImage(image, rotation) {
      const quarter = rotation % 180 === 90;
      return { bytes: new Uint8Array([9]), mimeType: `image/x-rot${rotation}`, width: quarter ? image.height : image.width, height: quarter ? image.width : image.height };
    },
  };
  const ocr = {
    reset() {}, async terminate() {},
    async recognize(img) {
      calls.push(img.mimeType);
      return img.mimeType === "image/x-rot90" ? { text: GOOD, confidence: 88, words: [], raw: "{}" } : { text: "x#q zzkq ~~|| qwrtp bcdfg ]]][[[", confidence: 20, words: [], raw: "{}" };
    },
  };
  return async () => ({ engines, ocr });
}
const addFiles = (files) => {
  const input = screen.getByTestId("doc-files");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
};
const status = (re) => waitFor(() => expect(screen.getByTestId("documents-status").textContent).toMatch(re), { timeout: 4000 });
const reviewStatus = (re) => waitFor(() => expect(screen.getByTestId("review-status").textContent).toMatch(re), { timeout: 4000 });
const onlyPage = async () => (await library.pages.listPages((await library.copies.listCurrent())[0].id))[0];

async function readSideways(names = ["sideways.png"]) {
  const calls = [];
  render(<DocumentsSection storage={storage} library={library} services={services(calls)} />);
  addFiles(names.map((n) => fakeFile(n, fixtureBytes("scan.png"))));
  await status(new RegExp(`Added: ${names.length} new`));
  fireEvent.click(screen.getByRole("button", { name: `Read ${names[0]}` }));
  await status(/^Read 1 pages\.$/);
  return calls;
}

describe("page orientation in Review text", () => {
  it("suggests the turn found by OCR; Turn and read again turns the page and reads it that way", async () => {
    const calls = await readSideways();
    expect(calls).toEqual(["image/png", "image/x-rot90", "image/x-rot180", "image/x-rot270"]);   // read, then the check
    const flag = await screen.findByTestId("looks-turned");
    expect(flag.textContent).toBe("1 page looks turned");
    fireEvent.click(flag);

    const dialog = await screen.findByTestId("text-review");
    const banner = await within(dialog).findByTestId("orientation-suggestion");
    expect(banner.textContent).toContain("This page looks turned 90°");
    expect(banner.textContent).toContain("Ștefan Hariton, născut la 1850");
    expect(within(banner).queryByRole("button", { name: "Turn all pages of this document" })).toBeNull();   // a single page
    expect((await onlyPage()).rotation).toBe(0);                                                             // nothing turned yet

    fireEvent.click(within(banner).getByRole("button", { name: "Turn and read again" }));
    await reviewStatus(/Page read again/);
    expect((await onlyPage()).rotation).toBe(90);
    expect(calls.at(-1)).toBe("image/x-rot90");
    await waitFor(() => expect(within(dialog).queryByTestId("orientation-suggestion")).toBeNull());
    expect(within(dialog).getByTestId("turned-page").dataset.rotation).toBe("90");
    expect(within(dialog).getByTestId("page-rotation").textContent).toBe("turned 90°");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Transcription (as read)" }));
    await waitFor(() => expect(dialog.textContent).toContain(GOOD));
    await waitFor(() => expect(screen.queryByTestId("looks-turned")).toBeNull());
  });

  it("Not now puts the suggestion aside; the turn buttons change the page's turn", async () => {
    await readSideways();
    fireEvent.click(await screen.findByTestId("looks-turned"));
    const dialog = await screen.findByTestId("text-review");
    fireEvent.click(within(await within(dialog).findByTestId("orientation-suggestion")).getByRole("button", { name: "Not now" }));
    await reviewStatus(/Suggestion put aside/);
    expect(within(dialog).queryByTestId("orientation-suggestion")).toBeNull();
    expect((await onlyPage()).rotation).toBe(0);
    // remembered: the document no longer counts the page, and reopening the page shows no suggestion
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("text-review")).toBeNull());
    await waitFor(() => expect(screen.queryByTestId("looks-turned")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Review text of sideways.png" }));
    const again = await screen.findByTestId("text-review");
    await within(again).findByRole("button", { name: "Turn right" });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(again).queryByTestId("orientation-suggestion")).toBeNull();

    fireEvent.click(within(again).getByRole("button", { name: "Turn right" }));
    await waitFor(async () => expect((await onlyPage()).rotation).toBe(90));
    fireEvent.click(within(again).getByRole("button", { name: "Turn upside down" }));
    await waitFor(async () => expect((await onlyPage()).rotation).toBe(270));
    fireEvent.click(within(again).getByRole("button", { name: "Turn left" }));
    await waitFor(async () => expect((await onlyPage()).rotation).toBe(180));
    await waitFor(() => expect(within(again).getByTestId("turned-page").dataset.rotation).toBe("180"));
  });

  it("Turn all pages turns the document's pages still upright and reads them in one batch", async () => {
    const calls = [];
    const pdf = { numPages: 3, getPage: async () => ({ view: [0, 0, 1000, 1400], rotate: 0, getTextContent: async () => ({ items: [] }) }), destroy() {} };
    const base = services(calls);
    const svc = async () => { const s = await base(); return { ...s, engines: { ...s.engines, openPdf: async () => pdf, renderPdfPage: async () => ({ bytes: new Uint8Array([1]), mimeType: "image/jpeg", width: 1000, height: 1400 }) } }; };
    render(<DocumentsSection storage={storage} library={library} services={svc} />);
    addFiles([fakeFile("register.pdf", fixtureBytes("scanned.pdf"))]);
    await status(/Added: 1 new/);
    fireEvent.click(screen.getByRole("button", { name: "Read register.pdf" }));
    await status(/^Read 3 pages\.$/);
    expect((await screen.findByTestId("looks-turned")).textContent).toBe("3 pages look turned");
    fireEvent.click(screen.getByTestId("looks-turned"));
    const dialog = await screen.findByTestId("text-review");
    const banner = await within(dialog).findByTestId("orientation-suggestion");
    calls.length = 0;
    fireEvent.click(within(banner).getByRole("button", { name: "Turn all pages of this document" }));
    await reviewStatus(/3 pages read again/);
    expect(calls).toEqual(["image/x-rot90", "image/x-rot90", "image/x-rot90"]);                    // read turned; no check
    const copy = (await library.copies.listCurrent())[0];
    expect((await library.pages.listPages(copy.id)).map((p) => p.rotation)).toEqual([90, 90, 90]);
    await waitFor(() => expect(screen.queryByTestId("looks-turned")).toBeNull());
  });

  it("a box drawn on a turned page is stored on the unrotated page", async () => {
    await readSideways();
    const page = await onlyPage();
    await library.pages.updatePage(page.id, { rotation: 90 });
    fireEvent.click(screen.getByRole("button", { name: "Review text of sideways.png" }));
    const dialog = await screen.findByTestId("text-review");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Records" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Draw entry box" }));
    const overlay = within(dialog).getByTestId("region-overlay");
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1400, height: 1000, right: 1400, bottom: 1000 });   // the page as shown: turned
    fireEvent.pointerDown(overlay, { clientX: 140, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 700, clientY: 500, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 700, clientY: 500, pointerId: 1 });
    await waitFor(() => expect(within(dialog).getAllByTestId("region-box")).toHaveLength(1));
    const drawn = (await library.pages.listRegions(page.id)).find((r) => r.kind === "block");
    expect(drawn.box).toEqual({ x0: 0.1, y0: 0.5, x1: 0.5, y1: 0.9 });     // (0.1,0.1)-(0.5,0.5) on screen, turned back
  });
});

describe("TurnedPage", () => {
  it("gives the outer box the turned shape and turns the page inside it", () => {
    const { container, rerender } = render(<TurnedPage rotation={90} width={1000} height={1400}><span>x</span></TurnedPage>);
    const outer = container.firstChild, inner = outer.firstChild;
    expect(outer.style.aspectRatio).toBe("1400 / 1000");
    expect(inner.style.transform).toBe("translate(-50%, -50%) rotate(90deg)");
    expect(parseFloat(inner.style.width)).toBeCloseTo(71.43, 1);
    expect(parseFloat(inner.style.height)).toBeCloseTo(140, 1);
    rerender(<TurnedPage rotation={0} width={1000} height={1400}><span>x</span></TurnedPage>);
    expect(container.querySelector("[data-testid=turned-page]")).toBeNull();
  });
});

describe("crops of a turned page", () => {
  it("are turned like the page: the outer box has the turned shape, the crop inside it is turned", () => {
    const box = { x0: 0.25, y0: 0.5, x1: 0.75, y1: 1 };                     // 500 x 700 px of a 1000 x 1400 page
    expect(turnedCropStyle("blob:x", box, 1000, 1400, 200, 0)).toMatchObject({ outer: { width: 200, height: 280 }, inner: null });
    const t = turnedCropStyle("blob:x", box, 1000, 1400, 200, 90);
    expect(t.outer).toMatchObject({ width: 200, height: 143 });              // 700 x 500 when turned
    expect(t.inner).toMatchObject({ width: 143, height: 200, transform: "translate(-50%, -50%) rotate(90deg)", backgroundSize: "200% 200%", backgroundPosition: "50% 100%" });
    expect(turnedCropStyle("blob:x", box, 1000, 1400, 200, 180).inner).toMatchObject({ width: 200, height: 280 });
    const { getByTestId } = render(<PageCrop data-testid="c" aria-label="crop" url="blob:x" box={box} pageWidth={1000} pageHeight={1400} width={200} rotation={270} />);
    expect(getByTestId("c").dataset.rotation).toBe("270");
    expect(getByTestId("c").firstChild.style.transform).toContain("rotate(270deg)");
  });
});
