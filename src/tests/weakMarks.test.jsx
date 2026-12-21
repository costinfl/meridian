import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { isWeakFact, ringOf, ringLine, weakCitationFacts, setWeakChecked, checkedWeakUnverified } from "../conclusions/weakCitations.js";
import GedcomExport from "../components/GedcomExport.jsx";
import { ItemModal } from "../components/ItemModal.jsx";
import { createSource } from "../models/project.js";
import { factRing } from "../theme.js";

// PR #56 review (2026-12-20): a fact on weak citations only has a dotted ring on the timeline (a), and the facts are
// counted in To review with the records (b).

describe("isWeakFact and the ring", () => {
  it("weak when every citation is questionable or unreliable", () => {
    expect(isWeakFact({ sourceId: "s", citations: [{ sourceId: "s", quality: 1 }, { sourceId: "t", quality: 0 }] })).toBe(true);
    expect(isWeakFact({ sourceId: "s", citations: [{ sourceId: "s", quality: 1 }, { sourceId: "t", quality: 2 }] })).toBe(false);
    expect(isWeakFact({ sourceId: "s", citations: [{ sourceId: "s", quality: 1 }, { sourceId: "t" }] })).toBe(false);
    expect(isWeakFact({ sourceId: "s" })).toBe(false);
    expect(isWeakFact({})).toBe(false);
  });
  it("the ring: red on weak citations, grey without a source; what it says (PR #56 review, a)", () => {
    const weak = { sourceId: "s", citations: [{ sourceId: "s", quality: 1 }] };
    expect([ringOf(weak), ringOf({ year: 1900 }), ringOf({ sourceId: "s" }), ringOf(null)]).toEqual(["weak", "none", null, null]);
    expect(ringLine(weak)).toBe("On weak citations only (questionable or unreliable)");
    expect(ringLine({ ...weak, weakChecked: true })).toBe("On weak citations only; checked: no better source found");
    expect(ringLine({ year: 1900 })).toBe("No source yet");
    expect(ringLine({ sourceId: "s" })).toBe("");
    expect(factRing("weak").outline).toMatch(/dotted #8A3033/);
    expect(factRing("none").outline).toMatch(/dotted rgba/);
    expect(factRing(null)).toEqual({});
  });
  it("checked, no better source: off the list, on the checked list; Look again undoes it (PR #56 review, b)", () => {
    const weak = (id) => ({ id, label: "Marries Elena", year: 1875, sourceId: "s", citations: [{ sourceId: "s", quality: 1 }] });
    const project = { people: [{ id: "p1", name: "Ion", birth: { year: 1850, sourceId: "s", citations: [{ sourceId: "s", quality: 0 }] }, death: {}, events: [weak("e1"), weak("e2")], periods: [], groups: [] }] };
    const a = setWeakChecked(project, { personId: "p1", kind: "event", itemId: "e1" }, true);
    expect(weakCitationFacts(a).map((f) => f.itemId)).toEqual([null, "e2"]);
    expect(weakCitationFacts(a, { checked: true }).map((f) => f.itemId)).toEqual(["e1"]);
    const b = setWeakChecked(a, { personId: "p1", kind: "birth" }, true);
    expect(b.people[0].birth.weakChecked).toBe(true);
    const c = setWeakChecked(b, { personId: "p1", kind: "event", itemId: "e1" }, false);
    expect("weakChecked" in c.people[0].events[0]).toBe(false);
    expect(weakCitationFacts(c).map((f) => f.itemId)).toEqual(["e1", "e2"]);
    expect(project.people[0].events[0].weakChecked).toBeUndefined();          // pure
  });
});

describe("the export dialog and the editor (PR #56 review, 2026-12-21)", () => {
  afterEach(() => cleanup());
  const papers = { ...createSource({ title: "Family papers" }), verified: false };
  const weakEvent = (over) => ({ id: "e1", label: "Marries Elena", type: "marriage", year: 1875, sourceId: papers.id, citations: [{ sourceId: papers.id, page: "the invitation", text: "", quality: 1 }], ...over });
  const people = [{ id: "p1", name: "Ion Hariton", sex: "M", birth: {}, death: {}, periods: [], groups: [], spouseIds: [],
    events: [weakEvent({ weakChecked: true }), weakEvent({ id: "e2", year: 1876, weakChecked: true, verified: true }), weakEvent({ id: "e3", year: 1877 })] }];

  it("the export dialog says how many checked weak facts it writes that are not verified (a)", async () => {
    expect(checkedWeakUnverified(people)).toBe(1);
    expect(checkedWeakUnverified([])).toBe(0);
    const saved = [], done = [];
    render(<GedcomExport people={people} sources={[papers]} baseName="tree" loadEvidence={null} onDownload={(b, n) => saved.push([b, n])} onDone={(m) => done.push(m)} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("gedcom-counts").textContent).toMatch(/ · 1 fact on weak citations, checked, included \(not verified\)$/));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(done).toHaveLength(1));
    expect(done[0]).toMatch(/; 1 fact on weak citations, checked, included \(not verified\)$/);
    expect((await saved[0][0].text()).match(/1 EVEN Marries Elena/g)).toHaveLength(2);   // e1 checked, e2 verified; e3 neither
  });

  it("the editor shows the check and sets or clears it (b)", () => {
    const saved = [];
    const show = (item, mode) => render(<ItemModal descriptor={{ mode, kind: "event", laneKey: "p:p1", laneId: "p1", laneIsPerson: true, item, id: item.id }}
      sources={[papers]} onSave={(x) => saved.push(x)} onDelete={() => {}} onClose={() => {}} />);
    show(weakEvent({ weakChecked: true }), "view");
    expect(screen.getByTestId("weak-checked-mark").textContent).toBe("Checked: no better source exists");
    cleanup();
    show(weakEvent({ id: "e3" }), "edit");
    const box = screen.getByLabelText("Checked: no better source exists");
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.weakChecked).toBe(true);
    expect(saved[0].values.citations).toBeUndefined();
    cleanup();
    show(weakEvent({ weakChecked: true }), "edit");
    expect(screen.getByLabelText("Checked: no better source exists").checked).toBe(true);
    fireEvent.click(screen.getByLabelText("Checked: no better source exists"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values.weakChecked).toBe(false);
    // a better citation: no longer weak, the box goes
    fireEvent.change(screen.getByLabelText("Citation quality"), { target: { value: "3" } });
    expect(screen.queryByLabelText("Checked: no better source exists")).toBeNull();
    cleanup();
    show(weakEvent({ id: "e4", citations: [{ sourceId: papers.id, page: "", text: "", quality: 2 }] }), "edit");
    expect(screen.queryByLabelText("Checked: no better source exists")).toBeNull();   // not weak
  });
});

describe("on the timeline", () => {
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
  it("the weak fact's marker has the ring and says why; To review counts it", async () => {
    const { storage } = await import("../storage/StorageService.js");
    const { createProject, normalizeProject, createSource } = await import("../models/project.js");
    const { SAMPLE_PEOPLE } = await import("../sampleData.js");
    const papers = createSource({ title: "Family papers" });
    const people = SAMPLE_PEOPLE.map((p) => (p.id !== "i1" ? p : { ...p, events: p.events.map((e, i) => (i === 0
      ? { ...e, sourceId: papers.id, citations: [{ sourceId: papers.id, page: "the invitation", text: "", quality: 1 }] } : e)) }));
    const weakLabel = people.find((p) => p.id === "i1").events[0].label;
    await storage.saveProject(normalizeProject(createProject("Hariton Family", { people, sources: [papers], settings: { focusPersonId: "i1", relativeIds: [], ctxSource: "builtin" } })));
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const chip = await screen.findByTestId("to-review-chip", {}, { timeout: 6000 });
    expect(chip.textContent).toBe("1 to review");                    // no records: the weak fact
    const dots = await screen.findAllByTestId("event-dot");
    const weak = dots.filter((d) => d.dataset.ring === "weak");
    expect(dots.filter((d) => d.dataset.ring === "none").length).toBeGreaterThan(0);   // the sample's facts without a source
    expect(weak).toHaveLength(1);
    expect(weak[0].style.outline).toMatch(/dotted/);
    fireEvent.mouseEnter(weak[0]);
    await waitFor(() => expect(document.body.textContent).toMatch(/On weak citations only \(questionable or unreliable\)/));
    expect(document.body.textContent).toMatch(new RegExp(weakLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    // the Legend's switch hides the grey rings, and shows them again
    fireEvent.click(screen.getByRole("button", { name: "Legend" }));
    const toggle = await screen.findByLabelText("Show the ring on facts without a source");
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getAllByTestId("event-dot").filter((d) => d.dataset.ring === "none")).toHaveLength(0));
    expect(screen.getAllByTestId("event-dot").filter((d) => d.dataset.ring === "weak")).toHaveLength(1);   // the red one stays
    await waitFor(async () => expect(await storage.getSetting("noSourceRing")).toBe(false));   // this device's setting
    expect((await storage.loadProject((await storage.listProjects())[0].id)).settings.noSourceRing).toBeUndefined();   // not the project's
    fireEvent.click(screen.getByLabelText("Show the ring on facts without a source"));
    await waitFor(() => expect(screen.getAllByTestId("event-dot").filter((d) => d.dataset.ring === "none").length).toBeGreaterThan(0));
    await waitFor(async () => expect(await storage.getSetting("noSourceRing")).toBe(true));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(chip);
    await screen.findByTestId("weak-citation-fact", {}, { timeout: 8000 });
    expect(screen.getByLabelText("records and facts to review").textContent).toBe("1");
    // checked: off the list and the count, still listed as checked
    fireEvent.click(screen.getByRole("button", { name: "Checked: no better source" }));
    await waitFor(() => expect(screen.queryByTestId("weak-citation-fact")).toBeNull());
    expect(screen.queryByLabelText("records and facts to review")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show checked (1)" }));
    expect(screen.getByTestId("weak-checked-fact").textContent).toMatch(/checked, no better source/);
    fireEvent.click(screen.getByRole("button", { name: "Look again" }));
    await waitFor(() => expect(screen.getByTestId("weak-citation-fact")).toBeInTheDocument());
  }, 20000);
});
