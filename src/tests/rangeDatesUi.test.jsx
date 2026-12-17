import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { boardStartOf, boardEndOf } from "../models/factDate.js";

// A role, group or era may have a day and month at each end (reviewer decision, 2026-12-16)
describe("days and months on a role, in the editor and on the board", () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    // jsdom lays nothing out: give the board a width, so it shows a span of years
    widthGetter = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1400 });
  });
  afterEach(() => {
    cleanup(); window.history.pushState({}, "", "/");
    if (widthGetter) Object.defineProperty(HTMLElement.prototype, "clientWidth", widthGetter);
  });
  let widthGetter;

  // Dumitru S. Hariton's role (Gheorghe D. Hariton was mayor too, 1893–1897)
  const bar = () => screen.getAllByTestId("period-bar").find((b) => b.title.startsWith("Mayor of Ploiești") && !b.title.includes("1893"));
  // the other mayor bar, 1893–1897 (four years, never edited): the board's scale at the moment of each check, so a
  // board that rescales while the app is still loading does not make the comparison drift
  const ref = () => screen.getAllByTestId("period-bar").find((b) => b.title.startsWith("Mayor of Ploiești") && b.title.includes("1893"));
  const width = (el) => parseFloat(el.style.width);
  const left = (el) => parseFloat(el.style.left);

  it("saves the dates, draws the bar from the start day to the end of the end month, refuses a start after the end, and goes back to years", async () => {
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await waitFor(() => expect(bar()).toBeTruthy(), { timeout: 5000 });
    expect(bar().title).toMatch(/^Mayor of Ploiești · 1869 – 1873/);
    expect(width(bar())).toBeCloseTo(width(ref()), 6);        // both four years
    fireEvent.click(screen.getByRole("button", { name: /research mode/ }));

    fireEvent.click(bar());
    let dialog = await screen.findByRole("dialog", {}, { timeout: 4000 });
    fireEvent.change(within(dialog).getByLabelText("From day"), { target: { value: "12" } });
    fireEvent.change(within(dialog).getByLabelText("From month"), { target: { value: "3" } });
    expect(within(dialog).getByLabelText("From calendar").value).toBe("julian");   // guessed for 1869
    fireEvent.change(within(dialog).getByLabelText("To month"), { target: { value: "6" } });
    expect(within(dialog).getByTestId("date-preview-from").textContent).toBe("12 March 1869 (Julian) = 24 March 1869 (Gregorian)");
    expect(within(dialog).getByTestId("date-preview-to").textContent).toBe("June 1873 (Julian)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 4000 });

    const dated = { start: 1869, startMonth: 3, startDay: 12, startCalendar: "julian", end: 1873, endMonth: 6, endCalendar: "julian" };
    await waitFor(() => expect(bar().title).toMatch(/^Mayor of Ploiești · 12 March 1869 \(Julian\) = 24 March 1869 \(Gregorian\) – June 1873 \(Julian\)/), { timeout: 4000 });
    const ppy = width(ref()) / 4;                             // 1893 – 1897 is four years wide
    expect(width(bar())).toBeCloseTo((boardEndOf(dated) - boardStartOf(dated)) * ppy, 3);
    expect(left(bar()) - left(ref())).toBeCloseTo((boardStartOf(dated) - 1893) * ppy, 3);

    // a start after the end is refused, with the reason
    fireEvent.click(bar());
    dialog = await screen.findByRole("dialog", {}, { timeout: 4000 });
    fireEvent.change(within(dialog).getByLabelText("From year"), { target: { value: "1874" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByRole("alert").textContent).toBe("The start comes after the end.");
    // back to years alone: the bar is where it was
    fireEvent.change(within(dialog).getByLabelText("From year"), { target: { value: "1869" } });
    fireEvent.change(within(dialog).getByLabelText("From day"), { target: { value: "" } });
    fireEvent.change(within(dialog).getByLabelText("From month"), { target: { value: "" } });
    fireEvent.change(within(dialog).getByLabelText("To month"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(bar().title).toMatch(/^Mayor of Ploiești · 1869 – 1873/), { timeout: 4000 });
    expect(width(bar())).toBeCloseTo(width(ref()), 6);        // four years again
    expect(left(bar()) - left(ref())).toBeCloseTo((1869 - 1893) * (width(ref()) / 4), 6);
  }, 20000);
});

describe("days and months on a new group, and on an era's details", () => {
  afterEach(() => cleanup());

  it("a new group keeps the day and month of each end; a bracket keeps plain years", async () => {
    const { ItemModal } = await import("../components/ItemModal.jsx");
    const saved = [];
    render(<ItemModal descriptor={{ mode: "create", kind: "group", laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item: { start: 1916, end: 1918 } }} onSave={(x) => saved.push(x)} onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText("Event group"), { target: { value: "War years" } });
    fireEvent.change(within(dialog).getByLabelText("From month"), { target: { value: "8" } });
    fireEvent.change(within(dialog).getByLabelText("From day"), { target: { value: "27" } });
    fireEvent.change(within(dialog).getByLabelText("From calendar"), { target: { value: "gregorian" } });
    fireEvent.change(within(dialog).getByLabelText("To month"), { target: { value: "11" } });
    fireEvent.change(within(dialog).getByLabelText("To day"), { target: { value: "11" } });
    fireEvent.change(within(dialog).getByLabelText("To calendar"), { target: { value: "gregorian" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(saved[0]).toMatchObject({ kind: "group", mode: "create", values: { label: "War years", start: 1916, startMonth: 8, startDay: 27, startCalendar: "gregorian", end: 1918, endMonth: 11, endDay: 11, endCalendar: "gregorian" } });
    // a bracket (same lane, same drag) has years only
    fireEvent.click(within(dialog).getByRole("button", { name: "Bracket" }));
    expect(within(dialog).queryByLabelText("From month")).toBeNull();
  });

  it("an era's details show its dates as written", async () => {
    const { ItemModal } = await import("../components/ItemModal.jsx");
    render(<ItemModal descriptor={{ mode: "view", kind: "era", item: { id: "e1", start: 1947, startMonth: 12, startDay: 30, startCalendar: "gregorian", end: 1989, endMonth: 12, endDay: 22, endCalendar: "gregorian", label: "People's Republic" } }} onSave={() => {}} onClose={() => {}} />);
    expect(screen.getByRole("dialog").textContent).toContain("30 December 1947 – 22 December 1989");
  });
});
