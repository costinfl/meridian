import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import PersonPanel from "../components/PersonPanel.jsx";
import { ItemModal } from "../components/ItemModal.jsx";
import { createProject, normalizeProject } from "../models/project.js";
import { setCoupleFact } from "../models/coupleFacts.js";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const E = (id, label, year, o = {}) => ({ id, label, year, type: "marriage", ...o });
const base = (events = true) => normalizeProject({ ...createProject("T"), people: [
  { id: "i", name: "Ion Hariton", sex: "M", birth: { year: 1850 }, spouseIds: ["l"], events: events ? [E("e1", "Marries Elena Băltăceanu", 1875)] : [] },
  { id: "l", name: "Elena Băltăceanu", sex: "F", birth: { year: 1856 }, spouseIds: ["i"], events: events ? [E("e2", "Marries Ion Hariton", 1876)] : [] },
], families: undefined });
let now;
function Host({ start, ...props }) {
  const [p, setP] = useState(start); now = p;
  return <PersonPanel project={p} personId="i" onChange={(fn) => setP(fn)} onOpenPerson={() => {}} onClose={() => {}} {...props} />;
}

describe("the couple in the family panel", () => {
  it("offers to join the two events, lets the date be chosen, joins on the click only, and Undo brings them back", () => {
    const start = base();
    render(<Host start={start} onEditCouple={() => {}} />);
    const offer = within(screen.getByTestId("join-marriage"));
    expect(now).toBe(start);
    expect(screen.queryByRole("button", { name: "Add marriage" })).toBe(null);
    fireEvent.click(offer.getByLabelText("1876 (Elena Băltăceanu)", { selector: "input[type=radio]" }));
    fireEvent.click(offer.getByRole("button", { name: "Join into one marriage" }));
    expect(now.families[0].marriage).toMatchObject({ year: 1876, note: "Also recorded: 1875" });
    expect(screen.getByTestId("couple-facts").textContent).toMatch(/married 1876/);
    expect(screen.queryByTestId("join-marriage")).toBe(null);
    fireEvent.click(within(screen.getByTestId("joined")).getByRole("button", { name: "Undo" }));
    expect(now).toBe(start);
  });
  it("Edit and Add open the couple's fact; removing the spouse says the marriage goes too", () => {
    let start = base(false);
    start = setCoupleFact(start, start.families[0].id, "marriage", { year: 1875, month: 10, day: 12, calendar: "julian", place: "Săhăteni" });
    const onEdit = vi.fn(), ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<Host start={start} onEditCouple={onEdit} />);
    expect(screen.getByTestId("couple-facts").textContent).toMatch(/married 12 Oct(ober)? 1875.*, Săhăteni/);
    fireEvent.click(screen.getByRole("button", { name: "Edit marriage" }));
    fireEvent.click(screen.getByRole("button", { name: "Add divorce" }));
    expect(onEdit.mock.calls).toEqual([[start.families[0].id, "marriage"], [start.families[0].id, "divorce"]]);
    fireEvent.click(screen.getByRole("button", { name: "Remove spouse Elena Băltăceanu" }));
    expect(ask.mock.calls[0][0]).toMatch(/Their marriage goes too/);
    expect(now).toBe(start);
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove spouse Elena Băltăceanu" }));
    expect(now.people[0].events).toEqual([]);
  });
  it("Living: automatic with its reason, or set", () => {
    render(<Host start={base()} />);
    expect(screen.getByTestId("living-auto").textContent).toMatch(/not living: born over 100 years ago/);
    fireEvent.change(screen.getByLabelText("Living"), { target: { value: "yes" } });
    expect(now.people[0].living).toBe("yes");
    fireEvent.change(screen.getByLabelText("Living"), { target: { value: "" } });
    expect(now.people[0].living).toBeUndefined();
  });
});

describe("the editor of a couple's marriage", () => {
  const item = { id: "f#marriage", familyId: "f", type: "marriage", label: "Marries Elena", year: 1875, place: "Săhăteni", assertionIds: [] };
  const open = (couple, it = item) => { const onSave = vi.fn(), onDelete = vi.fn(); render(<ItemModal descriptor={{ kind: "event", mode: "edit", id: it.id, laneId: "i", laneKey: "p:i", laneIsPerson: true, item: it, couple }} onSave={onSave} onDelete={onDelete} onClose={() => {}} />); return { onSave, onDelete }; };
  it("is titled for both, has no label or marker type, may have no year, and asks before deleting", () => {
    const { onSave, onDelete } = open({ which: "marriage", names: "Ion and Elena" });
    expect(screen.getByText("Marriage of Ion and Elena")).toBeTruthy();
    expect(screen.queryByText("Marker type")).toBe(null);
    fireEvent.change(screen.getByLabelText("Year"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave.mock.calls[0][0].values).toMatchObject({ year: null, place: "Săhăteni" });
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(ask.mock.calls[0][0]).toMatch(/both timelines/);
    expect(onDelete).not.toHaveBeenCalled();
  });
  it("a new one has nothing to delete", () => {
    open({ which: "divorce", names: "Ion and Elena", isNew: true }, { id: "f#divorce", familyId: "f", type: "divorce", label: "" });
    expect(screen.getByText("Divorce of Ion and Elena")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete" })).toBe(null);
  });
});
