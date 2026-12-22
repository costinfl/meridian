import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, within, cleanup, renderHook, act } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { Modal } from "../components/Modal.jsx";
import PeoplePicker from "../components/PeoplePicker.jsx";
import { SourcesPanel } from "../components/SourcesPanel.jsx";
import { ItemModal } from "../components/ItemModal.jsx";
import TreeCheck from "../components/TreeCheck.jsx";
import { searchPeople } from "../models/peopleSearch.js";
import { citedBy, removeSource } from "../models/sources.js";
import { backupDue, backupKey, workChanged } from "../models/backup.js";
import { useBackup } from "../hooks/useBackup.js";
import { createProject, createSource, normalizeProject, createEvent } from "../models/project.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";

const esc = (el = document.body) => fireEvent.keyDown(el, { key: "Escape" });
beforeEach(() => cleanup());
afterEach(() => vi.restoreAllMocks());

describe("dialogs", () => {
  it("Escape closes the top one only; × closes; the whole stack one by one", () => {
    const Two = () => {
      const [a, setA] = useState(true), [b, setB] = useState(true);
      return <>{a && <Modal title="Lower" onClose={() => setA(false)}>x</Modal>}{b && <Modal title="Upper" onClose={() => setB(false)}>y</Modal>}</>;
    };
    render(<Two />);
    esc();
    expect(screen.queryByRole("dialog", { name: "Upper" })).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Lower" })).getByRole("button", { name: "Close this window" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("a field that uses Escape itself keeps it", () => {
    const onClose = vi.fn();
    render(<Modal title="T" onClose={onClose}><input aria-label="rename" onKeyDown={(e) => { if (e.key === "Escape") e.preventDefault(); }} /></Modal>);
    esc(screen.getByLabelText("rename")); expect(onClose).not.toHaveBeenCalled();
    esc(); expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("the item editor asks before losing what was typed, and only then", () => {
    const onClose = vi.fn(), ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<ItemModal descriptor={{ kind: "event", mode: "edit", id: "e", item: createEvent({ year: 1900, label: "Moves" }), laneIsPerson: true }} onSave={() => {}} onDelete={() => {}} onClose={onClose} />);
    esc(); expect(onClose).toHaveBeenCalledTimes(1); expect(ask).not.toHaveBeenCalled();
    fireEvent.change(screen.getByDisplayValue("1900"), { target: { value: "1901" } });
    esc(); expect(ask).toHaveBeenCalledTimes(1); expect(onClose).toHaveBeenCalledTimes(1);
    ask.mockReturnValue(true); esc(); expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("finding a person", () => {
  const people = [{ id: "a", name: "Ștefan Băltăceanu", birth: { year: 1850 } }, { id: "b", name: "Ana Hariton", birth: { year: 1901 }, death: { year: 1985 } }, { id: "c", name: "Ion Hariton", birth: { year: 1850 } }];
  it("by part of a name without accents, by year, sorted by name", () => {
    const ids = (q) => searchPeople(people, q).map((p) => p.id);
    expect(ids("")).toEqual(["b", "c", "a"]);
    expect(ids("baltac")).toEqual(["a"]);
    expect(ids("hariton 185")).toEqual(["c"]);
    expect(ids("1985")).toEqual(["b"]);
    expect(ids("nobody")).toEqual([]);
  });
  it("arrows and Enter pick; Escape closes the list before the dialog; a long list says how many more", () => {
    const onPick = vi.fn(), onClose = vi.fn();
    const many = Array.from({ length: 600 }, (_, i) => ({ id: `p${i}`, name: `Person ${String(i).padStart(3, "0")}` }));
    render(<Modal title="T" onClose={onClose}><PeoplePicker label="Find" people={many} onPick={onPick} /></Modal>);
    const box = screen.getByRole("combobox", { name: "Find" });
    fireEvent.focus(box);
    expect(screen.getAllByRole("option")).toHaveLength(50);
    expect(screen.getByRole("listbox").textContent).toMatch(/550 more/);
    esc(box); expect(screen.queryByRole("listbox")).toBeNull(); expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "person 12" } });
    fireEvent.keyDown(box, { key: "ArrowDown" }); fireEvent.keyDown(box, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: "p112" }));
    esc(box); expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("sources", () => {
  const src = createSource({ title: "Register", type: "image", repository: "Archives", blobKey: "old", fileName: "old.png", mimeType: "image/png", librarySourceId: "L1" });
  function Host({ initial, storage, seen }) {
    const [p, setP] = useState(initial); seen.p = p;
    return <SourcesPanel sources={p.sources} people={p.people} storage={storage} onAdd={() => {}} onClose={() => {}} citedCount={(id) => citedBy(p, id)}
      onDelete={(id) => setP((x) => removeSource(x, id))} onUpdate={(id, patch) => setP((x) => ({ ...x, sources: x.sources.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))} />;
  }
  it("edited in the same form; a replaced file is saved beside the old one, which stays", async () => {
    const storage = { saveBlob: vi.fn(async () => {}), deleteBlob: vi.fn() }, seen = {};
    render(<Host initial={{ people: [], sources: [{ ...src, text: "kept" }] }} storage={storage} seen={seen} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Register" }));
    expect(screen.getByLabelText("Repository").value).toBe("Archives");
    expect(screen.getByTestId("source-linked").textContent).toMatch(/keeps its own copy/);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Register of 1850" } });
    fireEvent.change(screen.getByLabelText("File of the source"), { target: { files: [new File(["x"], "new.png", { type: "image/png" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Save source" }));
    await waitFor(() => expect(seen.p.sources[0].title).toBe("Register of 1850"));
    expect(seen.p.sources[0]).toMatchObject({ id: src.id, fileName: "new.png", librarySourceId: "L1", text: "kept" });
    expect(seen.p.sources[0].blobKey).not.toBe("old");
    expect(storage.deleteBlob).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("removing one that facts cite asks, says how many, and takes the citations of it along", () => {
    const e = { ...createEvent({ year: 1900, label: "Moves", sourceId: src.id }), citations: [{ sourceId: src.id, page: "1" }, { sourceId: "s2", page: "2" }], weakChecked: true };
    const p = normalizeProject({ ...createProject("T", { people: [{ id: "a", name: "A", birth: { year: 1850, sourceId: src.id }, events: [e] }, { id: "b", name: "B" }] }), sources: [src], families: [{ id: "f", partner1Id: "a", partner2Id: "b", children: [], marriage: { year: 1880, sourceId: src.id } }] });
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false), seen = {};
    render(<Host initial={p} storage={{}} seen={seen} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Register" }));
    expect(ask.mock.calls[0][0]).toMatch(/3 facts cite it/);   // the marriage once, though on both timelines
    expect(seen.p).toBe(p);
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove Register" }));
    expect(seen.p.sources).toEqual([]);
    expect(seen.p.people[0].birth.sourceId).toBeNull();
    expect(seen.p.people[0].events.find((x) => x.label === "Moves")).toMatchObject({ sourceId: "s2", citations: [{ sourceId: "s2", page: "2" }] });
    expect(seen.p.people[0].events.find((x) => x.label === "Moves").weakChecked).toBeUndefined();
    expect(seen.p.families[0].marriage).toMatchObject({ year: 1880, sourceId: null });
    expect(citedBy(seen.p, src.id)).toBe(0);
  });
});

describe("backup reminder", () => {
  const now = new Date("2026-12-22T12:00:00Z"), ago = (d) => new Date(now - d * 86400000).toISOString();
  it("after a change: at once without a backup, else after 14 days", () => {
    expect(backupDue({}, now)).toBe(false);
    expect(backupDue({ changedAt: ago(1) }, now)).toBe(true);
    expect(backupDue({ changedAt: ago(1), exportedAt: ago(13) }, now)).toBe(false);
    expect(backupDue({ changedAt: ago(1), exportedAt: ago(15) }, now)).toBe(true);
    expect(backupDue({ changedAt: ago(20), exportedAt: ago(15) }, now)).toBe(false);
  });
  it("what is only shown is no change, nor a place found by the lanes", () => {
    const p = normalizeProject(createProject("T", { people: SAMPLE_PEOPLE })), set = (s) => ({ ...p, updatedAt: "x", settings: { ...p.settings, ...s } });
    for (const s of [{ view: { left: 1, ppy: 2 } }, { focusPersonId: "i2" }, { relativeIds: ["i3"] }, { ctxOn: {} }, { placeLinks: { a: "p1" }, placeLinkAuto: { a: true } }, { placeLinks: { a: "none" } }]) expect(workChanged(p, set(s))).toBe(false);
    for (const s of [{ placeLinks: { a: "p1" } }, { matching: { x: 1 } }]) expect(workChanged(p, set(s))).toBe(true);
    expect(workChanged(p, { ...p, people: [...p.people] })).toBe(true);
  });
  it("is kept per project on the device; an export quiets it until the next change", async () => {
    const storage = freshStorage(), one = { ...createProject("One"), id: "one", updatedAt: "2026-12-01T00:00:00.000Z" }, two = { ...one, id: "two" };
    const { result, rerender } = renderHook(({ p }) => useBackup(storage, p), { initialProps: { p: one } });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(result.current.due).toBe(false);
    const changed = { ...one, name: "Uno", updatedAt: "2026-12-02T00:00:00.000Z" };
    await act(async () => rerender({ p: changed }));
    expect(result.current.due).toBe(true);
    await act(async () => rerender({ p: two }));
    await waitFor(() => expect(result.current.due).toBe(false));
    await act(async () => rerender({ p: changed }));
    await waitFor(() => expect(result.current.due).toBe(true));
    await act(async () => result.current.exported(new Date().toISOString()));
    expect(result.current.due).toBe(false);
    expect((await storage.getSetting(backupKey("one"))).exportedAt).toBeTruthy();
    await act(async () => rerender({ p: { ...changed, name: "Eins", updatedAt: new Date(Date.now() + 1000).toISOString() } }));
    expect(result.current.due).toBe(false);   // backed up today: quiet for 14 days
    await waitFor(async () => { const s = await storage.getSetting(backupKey("one")); expect(s.changedAt > s.exportedAt).toBe(true); });
  });
});

describe("the Check the tree window", () => {
  it("lists by level, opens a fact or the family, puts aside and looks again", () => {
    const f = (id, level, more = {}) => ({ id, level, check: "x", personId: "a", text: `Finding ${id}`, facts: [{ personId: "a", kind: "birth", itemId: null, label: "Birth" }], family: false, ...more });
    const calls = [], open = [f("1", "impossible", { family: true }), ...Array.from({ length: 60 }, (_, i) => f(`u${i}`, "unlikely"))];
    render(<TreeCheck open={open} aside={[f("z", "unlikely")]} nameOf={() => "Ana"} onOpenFact={(x) => calls.push(["fact", x.kind])} onOpenFamily={(id) => calls.push(["family", id])} onRight={(...a) => calls.push(a)} onClose={() => {}} />);
    expect(screen.getAllByTestId("tree-finding")).toHaveLength(50);
    fireEvent.click(screen.getByRole("button", { name: "Show more (11)" }));
    expect(screen.getAllByTestId("tree-finding")).toHaveLength(61);
    const first = within(screen.getAllByTestId("tree-finding")[0]);
    fireEvent.click(first.getByRole("button", { name: "Open Birth" }));
    fireEvent.click(first.getByRole("button", { name: "Open the family of Ana" }));
    fireEvent.click(first.getByRole("button", { name: "It is right" }));
    fireEvent.click(screen.getByRole("button", { name: "Show put aside (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(calls).toEqual([["fact", "birth"], ["family", "a"], ["1", true], ["z", false]]);
  });
});
