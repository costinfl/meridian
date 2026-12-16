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
  // a death in Ploiești of a man who lived at Săhăteni (counts there by residence), and a Săhăteni record with no date
  const more = { schemaVersion: "1", records: [
    { kind: "death", box: { x0: 0.05, y0: 0.45, x1: 0.95, y1: 0.6 }, eventDate: { asWritten: "3 Mai 1852", year: 1852, month: 5, day: 3 }, eventPlace: "Ploiești",
      personas: [{ key: "d", nameAsWritten: "Radu Hariton", role: "deceased", sex: "male", residence: "Săhăteni" }], relations: [], confidence: 0.9 },
    { kind: "marriage", box: { x0: 0.05, y0: 0.65, x1: 0.95, y1: 0.8 }, eventPlace: "Săhăteni",
      personas: [{ key: "g", nameAsWritten: "Ion Popa", role: "groom", sex: "male" }], relations: [], confidence: 0.9 }] };
  await ev.writeRecords({ library, runId: run.id, regionId: wholePageRegion.id, records: ev.toEvidence(more), addAssertion: (i) => library.assertions.propose(i) });
  // suggested links (proposed, as automated code may make): a mark is hollow until you confirm them
  for (const a of await library.assertions.listByStatus("proposed")) {
    if (!(a.property === "event.place" && a.originalValue === "Săhăteni") && a.property !== "residence") continue;
    await library.assertions.propose({ subjectType: a.subjectType, subjectId: a.subjectId, property: a.property, originalValue: a.originalValue, normalizedValue: { placeId: village.id }, runId: run.id, citation: a.citation, supersedesId: a.id });
  }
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

  it("a hollow mark while the place is proposed; a record where someone lived; undated records on the chip; the click lists the record; Open the page goes to Evidence", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(screen.getAllByTestId("ctx-records")).toHaveLength(2), { timeout: 6000 });
    const [mark, lived] = screen.getAllByTestId("ctx-records");
    expect(lived.getAttribute("aria-label")).toBe("1 death in 1852, your records");
    fireEvent.mouseEnter(lived);
    await waitFor(() => expect(document.body.textContent).toMatch(/1 because someone in it lived here/));
    fireEvent.click(lived);
    const livedDialog = await screen.findByRole("dialog", { name: "Your records · Săhăteni · 1852" });
    expect(livedDialog.textContent).toMatch(/lived here: Radu Hariton/);
    fireEvent.click(within(livedDialog).getByRole("button", { name: "Close" }));
    // the undated marriage: on the chip's hover
    expect(within(screen.getByTestId("ctx-chips-local")).getByRole("button", { name: "Săhăteni" }).title).toMatch(/1 undated record of yours \(no year to place it\)/);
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
