import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { isWeakFact } from "../conclusions/weakCitations.js";
import { weakRing } from "../theme.js";

// PR #56 review (2026-12-20): a fact on weak citations only has a dotted ring on the timeline (a), and the facts are
// counted in To review with the records (b).

describe("isWeakFact and the ring", () => {
  it("weak when every citation is questionable or unreliable", () => {
    expect(isWeakFact({ sourceId: "s", citations: [{ sourceId: "s", quality: 1 }, { sourceId: "t", quality: 0 }] })).toBe(true);
    expect(isWeakFact({ sourceId: "s", citations: [{ sourceId: "s", quality: 1 }, { sourceId: "t", quality: 2 }] })).toBe(false);
    expect(isWeakFact({ sourceId: "s", citations: [{ sourceId: "s", quality: 1 }, { sourceId: "t" }] })).toBe(false);
    expect(isWeakFact({ sourceId: "s" })).toBe(false);
    expect(isWeakFact({})).toBe(false);
    expect(weakRing(true)).toMatchObject({ outline: expect.stringMatching(/dotted/) });
    expect(weakRing(false)).toEqual({});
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
    const weak = dots.filter((d) => d.dataset.weak);
    expect(weak).toHaveLength(1);
    expect(weak[0].style.outline).toMatch(/dotted/);
    fireEvent.mouseEnter(weak[0]);
    await waitFor(() => expect(document.body.textContent).toMatch(/On weak citations only \(questionable or unreliable\)/));
    expect(document.body.textContent).toMatch(new RegExp(weakLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    fireEvent.click(chip);
    await screen.findByTestId("weak-citation-fact", {}, { timeout: 8000 });
    expect(screen.getByLabelText("records and facts to review").textContent).toBe("1");
  }, 20000);
});
