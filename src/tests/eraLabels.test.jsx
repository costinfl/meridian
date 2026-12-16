import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { layoutEraLabels, eraLabelWidth } from "../eraLabels.js";

// Era labels in their own row above the context lanes, so no lane item covers them (reviewer's choice, 2026-12-16)
describe("layoutEraLabels", () => {
  const xOf = (y) => (y - 1800) * 10;                       // 10 px a year from 1800
  const era = (id, x0, x1, label) => ({ id, x0, x1, label });

  it("puts each label at its era's start, or at the left edge when the era began before the view", () => {
    const { labels, rows } = layoutEraLabels([era("b", 1947, 1989, "Communist regime"), era("a", 1700, 1947, "Kingdom of Romania")], xOf, 2000);
    expect(rows).toBe(1);
    expect(labels.map((l) => [l.era.id, l.left, l.row])).toEqual([["a", 0, 0], ["b", 1470, 0]]);
  });

  it("sends a label that would overlap to the next row, and leaves out eras outside the view", () => {
    const items = [era("a", 1900, 1950, "First"), era("b", 1903, 1960, "Second"), era("c", 1990, 2000, "Third"), era("d", 2100, 2200, "Later")];
    const { labels, rows } = layoutEraLabels(items, xOf, 2000);
    expect(rows).toBe(2);
    expect(labels.map((l) => [l.era.id, l.row])).toEqual([["a", 0], ["b", 1], ["c", 0]]);
    expect(labels[0].width).toBe(eraLabelWidth("First"));
  });

  it("has one row even with no era in view", () => {
    expect(layoutEraLabels([], xOf, 2000)).toEqual({ labels: [], rows: 1 });
  });
});

describe("the era row on the board", () => {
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

  it("shows the labels above the context lanes, as buttons that open the era", async () => {
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const strip = await screen.findByTestId("era-strip", {}, { timeout: 5000 });
    expect(strip.textContent).toMatch(/^Eras/);
    // the row comes before the first context lane in the board
    const lane = document.querySelector('[data-lane^="ctx:"]');
    expect(strip.compareDocumentPosition(lane) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId("era-label").map((b) => b.textContent)).toEqual(["Kingdom of Romania", "Communist regime"]));
    fireEvent.click(screen.getByRole("button", { name: "Kingdom of Romania" }));
    const dialog = await screen.findByRole("dialog", { name: "Kingdom of Romania" });
    expect(dialog.textContent).toContain("1881 – 1947");
  }, 20000);
});
