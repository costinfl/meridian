import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";

// Your records on the Local lane (reviewer's choices, 2026-12-16): a baptism read at Săhăteni, its place linked to the
// gazetteer's Săhăteni, shows as a mark on the lane in Built-in only too; a click lists it and opens its page.
// the storage singleton keeps its database for the whole file: seed it once
let seeded = null;
const seed = () => (seeded ??= seedLibrary());
async function seedLibrary() {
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
      personas: [{ key: "g", nameAsWritten: "Ion Popa", role: "groom", sex: "male" }], relations: [], confidence: 0.9 },
    // read as "com. Săhăteni" and never linked: not on the lane; the chip and the Places panel say so
    { kind: "burial", box: { x0: 0.05, y0: 0.82, x1: 0.95, y1: 0.95 }, eventDate: { asWritten: "1855", year: 1855 }, eventPlace: "com. Săhăteni",
      personas: [{ key: "d", nameAsWritten: "Maria Popa", role: "deceased", sex: "female" }], relations: [], confidence: 0.9 }] };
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
    global.indexedDB ??= new IDBFactory();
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

  it("records read at the place but not linked: the chip's hover, the Places panel, and Review in Places on those texts", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(within(screen.getByTestId("ctx-chips-local")).getByRole("button", { name: "Săhăteni" }).title).toMatch(/1 of your records read here is not linked \(Evidence → Places\)/), { timeout: 6000 });
    expect(screen.getAllByTestId("ctx-records")).toHaveLength(2);   // the 1855 burial is not drawn
    fireEvent.click(screen.getByRole("button", { name: "Places" }));
    const row = await screen.findByTestId("place-unlinked");
    expect(row.textContent).toMatch(/1 of your records read as “com. Săhăteni” is not linked to this place/);
    fireEvent.click(within(row).getByRole("button", { name: "Review in Places" }));
    await waitFor(() => expect(window.location.hash).toBe("#evidence"));
    const focus = await screen.findByTestId("places-focus", {}, { timeout: 6000 });
    expect(focus.textContent).toMatch(/Showing the place texts of the timeline's Săhăteni/);
    await waitFor(() => expect(screen.getAllByTestId("place-group").map((g) => g.querySelector("strong").textContent)).toEqual(["com. Săhăteni"]), { timeout: 6000 });
    expect(within(focus).getByRole("button", { name: "← Back to the timeline" })).toBeTruthy();
    fireEvent.click(within(focus).getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getAllByTestId("place-group").length).toBeGreaterThan(1));
    expect(screen.queryByTestId("places-focus")).toBeNull();
  }, 20000);

  it("every record of a place (PR #37): Places → Records here, by date, undated last, the kind filter, the unlinked group; Show all records here… from a mark", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Places" }, { timeout: 6000 }));
    const open = await screen.findByRole("button", { name: "Records here (3)…" }, { timeout: 6000 });
    fireEvent.click(open);
    let dialog = await screen.findByRole("dialog", { name: "Records at Săhăteni" });
    expect(within(dialog).getByTestId("place-records-count").textContent).toBe("3 records · 1 baptism, 1 marriage, 1 death · 1 undated");
    const rows = () => within(dialog).getAllByTestId("records-row").filter((r) => !within(dialog).getByTestId("place-records-unlinked").contains(r));
    expect(rows().map((r) => r.textContent.slice(0, 4))).toEqual(["1850", "1852", "—mar"]);   // by date, undated last
    expect(rows()[0].textContent).toMatch(/also in it: Ioan Hariton \(father\)/);
    expect(rows()[0].textContent).toMatch(/place not yet confirmed/);
    expect(rows()[1].textContent).toMatch(/lived here: Radu Hariton/);
    fireEvent.click(within(dialog).getByRole("button", { name: "deaths (1)" }));
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toMatch(/death · 3 Mai 1852/);
    fireEvent.click(within(dialog).getByRole("button", { name: "all" }));
    const unlinked = within(dialog).getByTestId("place-records-unlinked");
    expect(unlinked.textContent).toMatch(/Read here, not linked yet \(1\)/);
    expect(unlinked.textContent).toMatch(/1855burial/);
    expect(unlinked.textContent).not.toMatch(/place not yet confirmed/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    // from a mark's list
    fireEvent.click(screen.getAllByTestId("ctx-records")[0]);
    dialog = await screen.findByRole("dialog", { name: "Your records · Săhăteni · 1850" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show all records here…" }));
    dialog = await screen.findByRole("dialog", { name: "Records at Săhăteni" });
    fireEvent.click(within(within(dialog).getByTestId("place-records-unlinked")).getByRole("button", { name: "Review in Places" }));
    await waitFor(() => expect(window.location.hash).toBe("#evidence"));
    expect((await screen.findByTestId("places-focus", {}, { timeout: 6000 })).textContent).toMatch(/Săhăteni/);
  }, 25000);

  it("PR #37 review: a chip's double-click opens its records; people accepted for someone in the tree link to their Family panel", async () => {
    await seed();
    const ev = await import("../evidence/index.js");
    const { storage } = await import("../storage/StorageService.js");
    const snap = await ev.createEvidenceLibrary(storage).searchIndex.snapshot();
    const child = snap.personas.find((p) => p.nameAsWritten === "Dumitru Hariton");
    const [{ id }] = await storage.listProjects();
    const project = await storage.loadProject(id);
    const now = new Date().toISOString();
    await storage.saveProject({ ...project, personaLinks: [{ id: "pl1", personId: "i1", personaId: child.id, status: "accepted", score: null, signals: null, method: "manual", rationale: "", decidedBy: "user", decidedAt: now, supersedesId: null, createdAt: now }] });
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(within(screen.getByTestId("ctx-chips-local")).getByRole("button", { name: "Săhăteni" }).title).toMatch(/double-click for its records$/), { timeout: 6000 });
    fireEvent.doubleClick(within(screen.getByTestId("ctx-chips-local")).getByRole("button", { name: "Săhăteni" }));
    const dialog = await screen.findByRole("dialog", { name: "Records at Săhăteni" });
    const links = within(dialog).getAllByTestId("records-person");
    expect(links.map((b) => b.textContent)).toEqual(["Dumitru Hariton"]);   // only the persona accepted for someone; Ioan stays plain text
    expect(within(dialog).getAllByTestId("records-others")[0].textContent).toBe("also in it: Ioan Hariton (father)");
    fireEvent.click(links[0]);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Family of Dumitru D. Hariton" })).toBeTruthy());
    expect(screen.queryByRole("dialog", { name: "Records at Săhăteni" })).toBeNull();
  }, 25000);

  it("← Back to the timeline from the filtered Places", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Places" }, { timeout: 6000 }));
    fireEvent.click(within(await screen.findByTestId("place-unlinked", {}, { timeout: 6000 })).getByRole("button", { name: "Review in Places" }));
    fireEvent.click(within(await screen.findByTestId("places-focus", {}, { timeout: 6000 })).getByRole("button", { name: "← Back to the timeline" }));
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(await screen.findByTestId("ctx-chips-local")).toBeTruthy();
  }, 20000);
});
