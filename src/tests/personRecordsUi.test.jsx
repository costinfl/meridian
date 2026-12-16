import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";

// Records on a person's lane (reviewer's choices, 2026-12-16): a baptism with Dumitru as child (accepted for the focus,
// i1) and Ioan as father (accepted for i2, in Compare): a square on each lane, hollow until it is evidence for a fact.
async function seed() {
  const ev = await import("../evidence/index.js");
  const { storage } = await import("../storage/StorageService.js");
  const { createProject, normalizeProject } = await import("../models/project.js");
  const { SAMPLE_PEOPLE, SAMPLE_ANNOTATIONS, SAMPLE_ERAS } = await import("../sampleData.js");
  const library = ev.createEvidenceLibrary(storage);
  const source = await library.sources.create({ title: "Registrul de botezuri, Săhăteni, 1850", kind: "parish-register" });
  const copy = (await library.copies.registerFile(new TextEncoder().encode("p7"), { sourceId: source.id, storage: { mode: "blob", blobKey: "k" } })).copy;
  const { wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 6, label: "7", width: 1000, height: 1400 });
  const run = await library.runs.startRun({ processor: "llm-extraction" });
  const x = { schemaVersion: "1", records: [{ kind: "baptism", box: { x0: 0.05, y0: 0.1, x1: 0.95, y1: 0.4 }, eventDate: { asWritten: "12 Martie 1850", year: 1850, month: 3, day: 12 }, eventPlace: "Săhăteni",
    personas: [{ key: "c", nameAsWritten: "Dumitru Hariton", role: "child", sex: "male" }, { key: "f", nameAsWritten: "Ioan Hariton", role: "father", sex: "male" }], relations: [], confidence: 0.9 }] };
  await ev.writeRecords({ library, runId: run.id, regionId: wholePageRegion.id, records: ev.toEvidence(x), addAssertion: (i) => library.assertions.propose(i) });
  const snap = await library.searchIndex.snapshot();
  const child = snap.personas.find((p) => p.role === "child"), father = snap.personas.find((p) => p.role === "father");
  const date = snap.assertions.find((a) => a.property === "event.date" && a.subjectType === "record");
  const now = new Date().toISOString();
  const link = (personId, personaId) => ({ id: crypto.randomUUID(), personId, personaId, status: "accepted", score: null, signals: null, method: "manual", rationale: "", decidedBy: "user", decidedAt: now, supersedesId: null, createdAt: now });
  const project = normalizeProject(createProject("Hariton Family", { people: SAMPLE_PEOPLE, annotations: SAMPLE_ANNOTATIONS, eras: SAMPLE_ERAS,
    settings: { focusPersonId: "i1", relativeIds: ["i2", "i5"], ctxSource: "builtin" } }));
  project.personaLinks = [link("i1", child.id), link("i2", father.id)];
  await storage.saveProject(project);
  return { storage, project, date };
}

describe("records on the person lanes", () => {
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

  it("a hollow square on each person's lane, the role on hover and in the list; solid once it is evidence for their birth", async () => {
    const { storage, project, date } = await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(screen.getAllByTestId("person-record")).toHaveLength(2), { timeout: 6000 });
    const [mine, father] = screen.getAllByTestId("person-record");
    expect(mine.getAttribute("aria-label")).toBe("1 record of Dumitru D. Hariton in 1850, not all used yet");
    expect(father.getAttribute("aria-label")).toMatch(/^1 record of Dumitru S\. Hariton in 1850/);
    fireEvent.mouseEnter(father);
    await waitFor(() => expect(document.body.textContent).toMatch(/baptism \(as father\) · not used yet/));
    expect(screen.getByRole("button", { name: "Family of Dumitru D. Hariton" }).title).toMatch(/1 record linked$/);
    fireEvent.click(mine);
    const dialog = await screen.findByRole("dialog", { name: "Records of Dumitru D. Hariton · 1850" });
    expect(within(dialog).getByTestId("records-row").textContent).toMatch(/baptism · 12 Martie 1850 · as child/);
    expect(within(dialog).getByTestId("records-used").textContent).toBe("not used yet");
    fireEvent.click(within(dialog).getByRole("button", { name: "Open the page" }));
    await waitFor(() => expect(window.location.hash).toBe("#evidence"));
    cleanup(); window.history.pushState({}, "", "/");

    // the record's date attached to the birth: the focus's square is solid, "evidence for: Birth"
    await storage.saveProject({ ...project, people: project.people.map((p) => (p.id === "i1" ? { ...p, birth: { ...p.birth, assertionIds: [date.id] } } : p)) });
    render(<App />);
    await waitFor(() => expect(screen.getAllByTestId("person-record")[0].getAttribute("aria-label")).toBe("1 record of Dumitru D. Hariton in 1850"), { timeout: 6000 });
    expect(screen.getAllByTestId("person-record")[0].style.background).not.toBe(screen.getAllByTestId("person-record")[1].style.background);
    fireEvent.click(screen.getAllByTestId("person-record")[0]);
    expect((await screen.findByTestId("records-used")).textContent).toBe("evidence for: Birth");
  }, 25000);
});
