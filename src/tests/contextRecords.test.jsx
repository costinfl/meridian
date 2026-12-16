import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";

// Your records on the Local lane (reviewer's choices, 2026-12-16): a baptism read at Săhăteni, its place linked to the
// gazetteer's Săhăteni, shows as a mark on the lane in Built-in only too; a click lists it and opens its page.
async function seed() {
  const ev = await import("../evidence/index.js");
  const { storage } = await import("../storage/StorageService.js");
  const { createProject, normalizeProject } = await import("../models/project.js");
  const { SAMPLE_PEOPLE, SAMPLE_ANNOTATIONS, SAMPLE_ERAS } = await import("../sampleData.js");
  const library = ev.createEvidenceLibrary(storage);
  const village = await library.places.createPlace({ kind: "settlement" });
  await library.places.addName({ placeId: village.id, name: "Săhăteni", language: "ro" });
  const source = await library.sources.create({ title: "Registrul de botezuri, Săhăteni, 1850", kind: "parish-register" });
  const copy = (await library.copies.registerFile(new TextEncoder().encode("p7"), { sourceId: source.id, storage: { mode: "blob", blobKey: "k" } })).copy;
  const { wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 6, label: "7", width: 1000, height: 1400 });
  const run = await library.runs.startRun({ processor: "llm-extraction" });
  const x = { schemaVersion: "1", records: [{ kind: "baptism", box: { x0: 0.05, y0: 0.1, x1: 0.95, y1: 0.4 }, eventDate: { asWritten: "12 Martie 1850", year: 1850, month: 3, day: 12 }, eventPlace: "Săhăteni",
    personas: [{ key: "c", nameAsWritten: "Dumitru Hariton", role: "child", sex: "male" }, { key: "f", nameAsWritten: "Ioan Hariton", role: "father", sex: "male" }], relations: [], confidence: 0.9 }] };
  await ev.writeRecords({ library, runId: run.id, regionId: wholePageRegion.id, records: ev.toEvidence(x), addAssertion: (i) => library.assertions.propose(i) });
  // a suggested link (proposed, as automated code may make): the mark is hollow until you confirm it
  const placeA = (await library.assertions.listByStatus("proposed")).find((a) => a.property === "event.place" && a.subjectType === "record");
  await library.assertions.propose({ subjectType: "record", subjectId: placeA.subjectId, property: "event.place", originalValue: placeA.originalValue, normalizedValue: { placeId: village.id }, runId: run.id, citation: placeA.citation, supersedesId: placeA.id });
  const project = normalizeProject(createProject("Hariton Family", { people: SAMPLE_PEOPLE, annotations: SAMPLE_ANNOTATIONS, eras: SAMPLE_ERAS,
    settings: { focusPersonId: "i1", relativeIds: ["i2", "i5"], ctxSource: "builtin", placeLinks: { sahateni: village.id } } }));
  await storage.saveProject(project);
  return { copy };
}

describe("your records on the Local lane", () => {
  let widthGetter;
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    widthGetter = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1400 });
  });
  afterEach(() => {
    cleanup(); window.history.pushState({}, "", "/");
    if (widthGetter) Object.defineProperty(HTMLElement.prototype, "clientWidth", widthGetter);
  });

  it("a hollow mark while the place is proposed; the click lists the record; Open the page goes to Evidence", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const mark = await screen.findByTestId("ctx-records", {}, { timeout: 6000 });
    expect(mark.getAttribute("aria-label")).toBe("1 baptism in 1850, your records");
    expect(mark.style.background).not.toBe(mark.style.borderColor);   // hollow: paper inside an ink border
    fireEvent.mouseEnter(mark);
    await waitFor(() => expect(document.body.textContent).toMatch(/1 not yet confirmed/));
    expect(document.body.textContent).toMatch(/Dumitru Hariton/);
    fireEvent.click(mark);
    const dialog = await screen.findByRole("dialog", { name: "Your records · Săhăteni · 1850" });
    const row = within(dialog).getByTestId("records-row");
    expect(row.textContent).toMatch(/baptism · 12 Martie 1850/);
    expect(row.textContent).toMatch(/Dumitru Hariton/);
    expect(row.textContent).toMatch(/place not yet confirmed/);
    fireEvent.click(within(row).getByRole("button", { name: "Open the page" }));
    await waitFor(() => expect(window.location.hash).toBe("#evidence"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Documents/ }).getAttribute("aria-current")).toBe("page"), { timeout: 6000 });
  }, 20000);
});
