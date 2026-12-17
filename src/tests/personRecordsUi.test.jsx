import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";

// Records on a person's lane (reviewer's choices, 2026-12-16): a baptism with Dumitru as child (accepted for the focus,
// i1) and Ioan as father (accepted for i2, in Compare): a square on each lane, hollow until it is evidence for a fact.
// the storage singleton keeps its database for the whole file: seed it once
let seeded = null;
const seed = () => (seeded ??= seedLibrary());
async function seedLibrary() {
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
  // and Ioan as father suggested for Gheorghe (i5), still waiting in Matches
  // (and, for the Family panel, Ioan accepted for Nicolae, i6, who is not on the board)
  project.personaLinks = [link("i1", child.id), link("i2", father.id), { ...link("i5", father.id), status: "candidate", decidedBy: null, decidedAt: null }, link("i6", father.id)];
  await storage.saveProject(project);
  return { storage, project, date };
}

describe("records on the person lanes", () => {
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
    expect(within(dialog).getByTestId("records-others").textContent).toBe("also in it: Ioan Hariton (father)");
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

  it("research mode: records waiting in Matches show dotted; a record not used yet offers Use for a fact…, which opens the fact with the name searched", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(screen.getAllByTestId("person-record").length).toBeGreaterThanOrEqual(2), { timeout: 6000 });
    expect(screen.queryByTestId("person-record-waiting")).toBeNull();   // not outside research mode
    // outside research mode the list offers nothing to change
    fireEvent.click(screen.getAllByTestId("person-record")[1]);
    let dialog = await screen.findByRole("dialog", { name: "Records of Dumitru S. Hariton · 1850" });
    expect(within(dialog).queryByRole("button", { name: "Use for a fact…" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: /research mode/ }));
    const wait = await screen.findByTestId("person-record-waiting");
    expect(wait.getAttribute("aria-label")).toBe("1 record waiting in Matches for Gheorghe D. Hariton in 1850");
    fireEvent.click(wait);
    dialog = await screen.findByRole("dialog", { name: "Records of Gheorghe D. Hariton · 1850 · waiting in Matches" });
    expect(within(dialog).getByTestId("records-used").textContent).toBe("waiting in Matches: not accepted for this person yet");
    expect(within(dialog).queryByRole("button", { name: "Use for a fact…" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getAllByTestId("person-record")[1]);
    dialog = await screen.findByRole("dialog", { name: "Records of Dumitru S. Hariton · 1850" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Use for a fact…" }));
    const choices = within(dialog).getByTestId("fact-choices");
    expect(within(choices).getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining(["Birth", "Death"]));
    fireEvent.click(within(choices).getByRole("button", { name: "Birth" }));
    // the birth's editor, its evidence search already run for the name as written ("Ioan Hariton")
    const editor = await screen.findByRole("dialog", {}, { timeout: 4000 });
    await waitFor(() => expect(within(editor).getByDisplayValue("Ioan Hariton")).toBeTruthy(), { timeout: 4000 });
  }, 25000);

  it("a lane's records list: Show all records… opens the person's family panel on its Records", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(screen.getAllByTestId("person-record").length).toBeGreaterThanOrEqual(2), { timeout: 6000 });
    fireEvent.mouseEnter(screen.getAllByTestId("person-record")[1]);
    await waitFor(() => expect(document.body.textContent).toMatch(/Show all records…/));
    fireEvent.click(screen.getAllByTestId("person-record")[1]);
    const dialog = await screen.findByRole("dialog", { name: "Records of Dumitru S. Hariton · 1850" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show all records…" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Family of Dumitru S. Hariton" })).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("panel-records-count").textContent).toBe("1 record · 1 not used yet"), { timeout: 6000 });
  }, 25000);

  it("the Family panel lists a person's records: counts, the filter, waiting ones in research mode, also off the board", async () => {
    await seed();
    const closePanel = () => fireEvent.mouseDown(screen.getByTestId("person-panel").closest("[role=dialog]").parentElement);   // the backdrop
    const { default: App } = await import("../App.jsx");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Family of Dumitru S. Hariton" }, { timeout: 6000 }));
    let panel = await screen.findByTestId("panel-records");
    await waitFor(() => expect(within(panel).getByTestId("panel-records-count").textContent).toBe("1 record · 1 not used yet"), { timeout: 6000 });
    const row = within(panel).getByTestId("records-row");
    expect(row.textContent).toMatch(/^1850Baptism|^1850baptism/i);
    expect(row.textContent).toMatch(/as father/);
    expect(within(row).getByTestId("records-others").textContent).toBe("also in it: Dumitru Hariton (child)");
    expect(within(panel).queryByRole("button", { name: "Use for a fact…" })).toBeNull();   // not outside research mode
    fireEvent.click(within(panel).getByRole("button", { name: "not used yet" }));
    expect(within(panel).getAllByTestId("records-row")).toHaveLength(1);
    // off the board: Nicolae, through the family links (Dumitru D.'s children)
    closePanel();
    fireEvent.click(screen.getByRole("button", { name: "Family of Dumitru D. Hariton" }));
    fireEvent.click(within(await screen.findByTestId("panel-children")).getByRole("button", { name: "Nicolae D. Hariton" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Family of Nicolae D. Hariton" })).toBeTruthy());
    panel = screen.getByTestId("panel-records");
    await waitFor(() => expect(within(panel).getByTestId("panel-records-count").textContent).toBe("1 record · 1 not used yet"), { timeout: 6000 });
    closePanel();

    // Gheorghe: nothing accepted; in research mode, the waiting record, and Use for a fact… for Dumitru S.
    fireEvent.click(screen.getByRole("button", { name: "Family of Gheorghe D. Hariton" }));
    panel = await screen.findByTestId("panel-records");
    await waitFor(() => expect(within(panel).getByTestId("panel-records-count").textContent).toBe("No records linked yet: accept them in Evidence → Matches."), { timeout: 6000 });
    expect(within(panel).queryByTestId("panel-records-waiting")).toBeNull();
    closePanel();
    fireEvent.click(screen.getByRole("button", { name: /research mode/ }));
    fireEvent.click(screen.getByRole("button", { name: "Family of Gheorghe D. Hariton" }));
    expect((await screen.findByTestId("panel-records-waiting", {}, { timeout: 6000 })).textContent).toMatch(/Waiting in Matches \(1\).*as father.*waiting in Matches: not accepted/);
    closePanel();
    fireEvent.click(screen.getByRole("button", { name: "Family of Dumitru S. Hariton" }));
    panel = await screen.findByTestId("panel-records");
    fireEvent.click(await within(panel).findByRole("button", { name: "Use for a fact…" }, { timeout: 6000 }));
    fireEvent.click(within(within(panel).getByTestId("fact-choices")).getByRole("button", { name: "Birth" }));
    await waitFor(() => expect(screen.queryByTestId("panel-records")).toBeNull());
    const editor = await screen.findByRole("dialog", {}, { timeout: 4000 });
    await waitFor(() => expect(within(editor).getByDisplayValue("Ioan Hariton")).toBeTruthy(), { timeout: 4000 });
    // Open the page from the panel
    fireEvent.click(within(editor).getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Family of Dumitru S. Hariton" }));
    fireEvent.click(await within(await screen.findByTestId("panel-records")).findByRole("button", { name: "Open the page" }, { timeout: 6000 }));
    await waitFor(() => expect(window.location.hash).toBe("#evidence"));
  }, 30000);

  it("research mode: Detach from Birth on a record row, the row back to not used yet, and Undo (PR #36)", async () => {
    const { storage, project, date } = await seed();
    const ev = await import("../evidence/index.js");
    const library = ev.createEvidenceLibrary(storage);
    if ((await library.assertions.get(date.id)).status !== "confirmed") await library.assertions.confirmAssertion(date.id, { decidedBy: "user" });
    await storage.saveProject({ ...project,
      people: project.people.map((p) => (p.id === "i1" ? { ...p, birth: { ...p.birth, assertionIds: [date.id] } } : p)),
      conclusionEvidence: [{ id: "ce1", conclusion: { kind: "fact", id: "i1#birth" }, assertionId: date.id, stance: "supports", createdAt: "2026-12-16T09:00:00.000Z" }] });
    const { default: App } = await import("../App.jsx");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Family of Dumitru D. Hariton" }, { timeout: 6000 }));
    let panel = await screen.findByTestId("panel-records");
    await waitFor(() => expect(within(panel).getByTestId("records-used").textContent).toBe("evidence for: Birth"), { timeout: 6000 });
    expect(within(panel).queryByRole("button", { name: "Detach from Birth" })).toBeNull();   // not outside research mode
    fireEvent.mouseDown(screen.getByTestId("person-panel").closest("[role=dialog]").parentElement);
    fireEvent.click(screen.getByRole("button", { name: /research mode/ }));
    fireEvent.click(screen.getByRole("button", { name: "Family of Dumitru D. Hariton" }));
    panel = await screen.findByTestId("panel-records");
    fireEvent.click(await within(panel).findByRole("button", { name: "Detach from Birth" }, { timeout: 6000 }));
    await waitFor(() => expect(within(panel).getByTestId("records-detached").textContent).toMatch(/^Detached from Birth\. The fact's own values are unchanged\./));
    await waitFor(() => expect(within(panel).getByTestId("records-used").textContent).toBe("not used yet"), { timeout: 6000 });
    expect(within(panel).getByTestId("records-once").textContent).toBe("once evidence for: Birth (detached)");   // the trail (review b)
    fireEvent.click(within(panel).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(panel).getByTestId("records-used").textContent).toBe("evidence for: Birth"), { timeout: 6000 });
    expect(within(panel).queryByTestId("records-once")).toBeNull();
    expect(within(panel).getByRole("button", { name: "Detach from Birth" })).toBeTruthy();
  }, 30000);

  it("research mode: Add Birth from this record for a person with no birth; Undo takes it off (reviewer's choices, 2026-12-16)", async () => {
    const { storage, project } = await seed();
    const ev = await import("../evidence/index.js");
    const snap = await ev.createEvidenceLibrary(storage).searchIndex.snapshot();
    const child = snap.personas.find((p) => p.role === "child");
    const now = new Date().toISOString();
    // Nicolae (i6, off the board) with no birth, accepted as the child of the baptism
    await storage.saveProject({ ...project, conclusionEvidence: [],
      people: project.people.map((p) => (p.id === "i6" ? { ...p, birth: { year: null, assertionIds: [], preferredAssertionId: null } } : p)),
      personaLinks: [{ id: "x6", personId: "i6", personaId: child.id, status: "accepted", score: null, signals: null, method: "manual", rationale: "", decidedBy: "user", decidedAt: now, supersedesId: null, createdAt: now }] });
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const openNicolae = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Family of Dumitru D. Hariton" }, { timeout: 6000 }));
      fireEvent.click(within(await screen.findByTestId("panel-children")).getByRole("button", { name: "Nicolae D. Hariton" }));
      return screen.findByTestId("panel-records");
    };
    let panel = await openNicolae();
    await waitFor(() => expect(within(panel).getByTestId("records-used").textContent).toBe("not used yet"), { timeout: 6000 });
    expect(within(panel).queryByRole("button", { name: /Add Birth/ })).toBeNull();   // not outside research mode
    fireEvent.mouseDown(screen.getByTestId("person-panel").closest("[role=dialog]").parentElement);
    fireEvent.click(screen.getByRole("button", { name: /research mode/ }));
    panel = await openNicolae();
    fireEvent.click(await within(panel).findByRole("button", { name: /^(Confirm and add|Add) Birth/ }, { timeout: 6000 }));
    await waitFor(() => expect(within(panel).getByTestId("records-added").textContent).toMatch(/^Added Birth: 12 March 1850.*Săhăteni\. The record is attached as its evidence\.Undo$/), { timeout: 6000 });
    await waitFor(() => expect(within(panel).getByTestId("records-used").textContent).toBe("evidence for: Birth"), { timeout: 6000 });
    expect(screen.getByTestId("person-panel").textContent).toMatch(/born 12 March 1850/);
    fireEvent.click(within(panel).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(panel).getByTestId("records-used").textContent).toBe("not used yet"), { timeout: 6000 });
    expect(within(panel).getByTestId("records-added").textContent).toBe("Undone. The record's values stay confirmed.");
    expect(screen.getByTestId("person-panel").textContent).not.toMatch(/born 12 March/);
  }, 30000);

  it("research mode: Add … as father (new person) from the baptism; the Family panel shows him; Undo takes him off (2026-12-17)", async () => {
    const { storage, project } = await seed();
    const ev = await import("../evidence/index.js");
    const { setParents } = await import("../models/families.js");
    const snap = await ev.createEvidenceLibrary(storage).searchIndex.snapshot();
    const child = snap.personas.find((p) => p.role === "child");
    const now = new Date().toISOString();
    // Nicolae (i6) with no parents on the timeline, accepted as the child; the father of the record is linked to no one
    const nicolae = project.people.find((p) => p.id === "i6"), mother = project.people.find((p) => p.id === nicolae.motherId);
    const bare = setParents({ ...project, conclusionEvidence: [] }, "i6", { motherId: mother.id });   // reached through his mother
    await storage.saveProject({ ...bare,
      personaLinks: [{ id: "x6", personId: "i6", personaId: child.id, status: "accepted", score: null, signals: null, method: "manual", rationale: "", decidedBy: "user", decidedAt: now, supersedesId: null, createdAt: now }] });
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const familyButton = await screen.findByRole("button", { name: "Family of Dumitru D. Hariton" }, { timeout: 6000 });
    const mode = screen.getByRole("button", { name: /research mode/ });
    if (!/✓/.test(mode.textContent)) fireEvent.click(mode);
    fireEvent.click(familyButton);
    fireEvent.click(within(await screen.findByTestId("panel-spouses")).getByRole("button", { name: mother.name }));
    fireEvent.click(within(await screen.findByTestId("panel-children")).getByRole("button", { name: "Nicolae D. Hariton" }));
    const panel = await screen.findByTestId("panel-records");
    expect(screen.getByTestId("panel-father").textContent).toMatch(/not known/);
    fireEvent.click(await within(panel).findByRole("button", { name: "Add Ioan Hariton as father (new person)" }, { timeout: 6000 }));
    await waitFor(() => expect(within(panel).getByTestId("records-relative").textContent)
      .toBe("Added Ioan Hariton as Nicolae D. Hariton's father. New person made from the record and linked to it.Undo"), { timeout: 6000 });
    await waitFor(() => expect(screen.getByTestId("panel-father").textContent).toMatch(/Ioan Hariton/));
    await waitFor(() => expect(within(panel).getByTestId("records-relatives").textContent).toBe("relations it shows: father Ioan Hariton"), { timeout: 6000 });
    fireEvent.click(within(panel).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByTestId("panel-father").textContent).toMatch(/not known/));
    expect(within(panel).getByTestId("records-relative").textContent).toBe("Undone.");
    await waitFor(() => expect(within(panel).getByRole("button", { name: "Add Ioan Hariton as father (new person)" })).toBeTruthy(), { timeout: 6000 });
  }, 30000);
});

describe("N to review on the timeline (PR #42 review, a)", () => {
  beforeEach(() => {
    global.indexedDB ??= new IDBFactory();
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { cleanup(); window.history.pushState({}, "", "/"); });
  it("the toolbar counts records with proposed values and opens To review", async () => {
    await seed();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const chip = await screen.findByTestId("to-review-chip", {}, { timeout: 6000 });
    expect(chip.textContent).toBe("1 to review");
    fireEvent.click(chip);
    await waitFor(() => expect(screen.getByTestId("review-section")).toBeInTheDocument());
    expect(window.location.hash).toBe("#evidence");
    await waitFor(() => expect(screen.getAllByTestId("review-card")).toHaveLength(1));
    expect(screen.getByRole("button", { name: /^To review/ }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByTestId("to-review-chip")).toBeNull();   // not on the Evidence page
  }, 15000);
});
