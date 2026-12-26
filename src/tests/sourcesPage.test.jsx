import React, { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { createProject, createSource, normalizeProject } from "../models/project.js";
import SourcesPage from "../components/SourcesPage.jsx";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import { ItemModal } from "../components/ItemModal.jsx";
import { exportGedcom, parseGedcom } from "../gedcom.js";
import { useSourceWords } from "../hooks/useSourceWords.js";

afterEach(cleanup);
const projectOf = (name, sources, more = {}) => normalizeProject({ ...createProject(name), people: [{ id: "a", name: "Ana Pop", birth: { year: 1850, verified: true } }], families: [], sources, ...more });
function Host({ initial, storage, seen, evidence = true, ...rest }) {
  const [p, setP] = useState(initial); seen.p = p; seen.set = setP;
  return <SourcesPage project={p} storage={storage} evidence={evidence} onChange={(fn) => setP(fn)} onClose={() => {}} onOpenPerson={() => {}} onOpenDocuments={() => {}} {...rest} />;
}
const row = (name) => within(screen.getByRole("list", { name: "Sources" })).getByRole("button", { name });
const setup = () => { const storage = freshStorage(); return { storage, lib: createEvidenceLibrary(storage), seen: {} }; };

describe("the Sources page", () => {
  it("edits the work and what is kept here in one form; both sides change, and another project takes it over when opened", async () => {
    const { storage, lib, seen } = setup(), w = await lib.sources.create({ title: "Regster" });
    const other = projectOf("The Ion family", [createSource({ id: "o", title: "Regster", librarySourceId: w.id })]);
    await storage.saveProject(other);
    render(<Host initial={projectOf("Mine", [createSource({ id: "s", title: "Regster", librarySourceId: w.id })])} storage={storage} seen={seen} />);
    await screen.findByText("Regster"); fireEvent.click(row(/^Regster/)); fireEvent.click(screen.getByRole("button", { name: "Edit…" }));
    await waitFor(() => expect(screen.getByTestId("source-shared").textContent).toMatch(/The Ion family/));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Register" } }); fireEvent.change(screen.getByLabelText("Fond"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Archive, or who keeps it"), { target: { value: "Archives Buzău" } }); fireEvent.change(screen.getByLabelText("Description"), { target: { value: "mine only" } });
    await new Promise((r) => setTimeout(r, 3)); fireEvent.click(screen.getByRole("button", { name: "Save source" }));
    await waitFor(() => expect(seen.p.sources[0]).toMatchObject({ title: "Register", callNumber: { fond: "12" }, repository: "Archives Buzău", description: "mine only" }));
    expect(await lib.sources.get(w.id)).toMatchObject({ title: "Register", callNumber: { fond: "12" } });
    cleanup();
    const got = {}; function Other() { const [p, setP] = useState({ ...other, sources: [{ ...other.sources[0], workAt: w.updatedAt }] }); got.p = p; useSourceWords({ project: p, storage, enabled: true, onChange: setP }); return null; }
    render(<Other />); await waitFor(() => expect(got.p.sources[0]).toMatchObject({ title: "Register", repository: "Archives Buzău", description: "" }));
  });
  it("offers to join, joins with the chosen words, and undoes it; Not the same is not asked again", async () => {
    const { storage, lib, seen } = setup(), w = await lib.sources.create({ title: "census 1838", citation: "Library's" }), first = projectOf("Mine", [createSource({ id: "s", title: "Census 1838", citation: "Mine" })]);
    render(<Host initial={first} storage={storage} seen={seen} />);
    fireEvent.click(await screen.findByRole("button", { name: "2 sources may be the same" }));
    fireEvent.click(screen.getByRole("radio", { name: /Library's/ })); fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() => expect(seen.p.sources[0]).toMatchObject({ librarySourceId: w.id, title: "Census 1838", citation: "Library's" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" })); await waitFor(() => expect(seen.p.sources).toEqual(first.sources));
    fireEvent.click(await screen.findByRole("button", { name: "Not the same" })); await waitFor(() => expect(screen.queryByTestId("source-pairs")).toBeNull());
  });
  it("nearly the same title is offered below the certain pairs, under its own words", async () => {
    const { storage, seen } = setup(), s = (id, title) => createSource({ id, title });
    render(<Host initial={projectOf("Mine", [s("a1", "Census"), s("a2", "census"), s("b1", "Family letters"), s("b2", "Familly letters")])} storage={storage} seen={seen} />);
    await screen.findByRole("button", { name: "2 sources may be the same" }); fireEvent.click(screen.getByRole("button", { name: "2 sources have nearly the same title" }));
    const near = within(screen.getByTestId("source-pairs-near")); fireEvent.click(near.getByRole("radio", { name: /Family letters/ })); fireEvent.click(near.getByRole("button", { name: "Join" }));
    await waitFor(() => expect(seen.p.sources.map((x) => x.title)).toEqual(["Census", "census", "Family letters"]));
  });
  it("words that differ are shown and settled by hand; a work of the switch can be added", async () => {
    const { storage, lib, seen } = setup(), w = await lib.sources.create({ title: "Library title" }); await lib.sources.create({ title: "Unused book", kind: "book" });
    render(<Host initial={projectOf("Mine", [createSource({ id: "s", title: "My title", librarySourceId: w.id })])} storage={storage} seen={seen} />);
    await screen.findByText(/worded differently/); expect(screen.queryByText("Unused book")).toBeNull();
    fireEvent.click(row(/^My title/)); fireEvent.click(screen.getByRole("radio", { name: /Library title/ })); fireEvent.click(screen.getByRole("button", { name: "Use these words" }));
    await waitFor(() => expect(seen.p.sources[0].title).toBe("Library title"));
    fireEvent.click(screen.getByRole("checkbox", { name: /All my works/ })); fireEvent.click(row(/^Unused book/)); fireEvent.click(screen.getByRole("button", { name: "Add to this project" }));
    expect(seen.p.sources).toHaveLength(2); expect(seen.p.sources[1]).toMatchObject({ title: "Unused book", kind: "book" });
  });
});

describe("the one list elsewhere", () => {
  it("a fact can cite a work known only through records", () => {
    const save = vi.fn(), works = [createSource({ id: "work-1", title: "Register of records" })];
    render(<ItemModal descriptor={{ kind: "event", mode: "edit", id: "e", laneIsPerson: true, laneKey: "p:a", laneId: "a", item: { id: "e", year: 1870, label: "Moves", type: "note" } }} sources={[]} works={works} storage={{ loadBlob: async () => null }} onSave={save} onDelete={() => {}} onClose={() => {}} />);
    const select = screen.getAllByRole("combobox").find((s) => within(s).queryByRole("option", { name: "Register of records" })); fireEvent.change(select, { target: { value: "work-1" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ })); expect(save.mock.calls[0][0].values.sourceId).toBe("work-1");
  });
  it("Documents: a title of the project links its source; a wrong choice can be changed", async () => {
    const { storage, lib } = setup(), wrong = await lib.sources.create({ title: "Wrong" });
    const { copy } = await lib.copies.registerFile(new Blob(["x"]), { fileName: "a.jpg", mimeType: "image/jpeg", sourceId: wrong.id, storage: { mode: "blob", blobKey: "k" } });
    let p = projectOf("Mine", [createSource({ id: "s", title: "Right" })]);
    render(<DocumentsSection storage={storage} library={lib} project={p} onProjectChange={(fn) => { p = fn(p); }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Change the source of a.jpg" })); const box = screen.getByLabelText("Source title for a.jpg"); expect(box.value).toBe("Wrong");
    fireEvent.change(box, { target: { value: "right" } }); fireEvent.click(screen.getByRole("button", { name: "Set source" }));
    await screen.findByText(/Source: Right/); expect(p.sources[0].librarySourceId).toBe((await lib.copies.get(copy.id)).sourceId);
    expect(await lib.sources.list()).toHaveLength(2);
  });
  it.each(["5.5.1", "7.0"])("GEDCOM %s: a linked source and its work are one record, with its archive reference, out and back in", (version) => {
    const s = createSource({ id: "s", title: "Register", librarySourceId: "w", callNumber: { fond: "12", inventory: "", file: "45" } });
    const p = projectOf("Mine", [s]); p.people[0].birth = { year: 1850, verified: true, sourceId: "s" };
    const evidence = { sources: [{ id: "w", title: "Register", repository: "Archives Buzău", reference: "fond 12, file 45", citation: "" }], factCitations: { "a#birth": [{ sourceId: "w", page: "4", text: "Ana" }] }, linkedRecords: {} };
    const out = exportGedcom(p.people, { sources: p.sources, version, evidence });
    expect(out.match(/^0 @S\d+@ SOUR$/gm)).toHaveLength(1); expect(out.match(/^2 SOUR /gm)).toHaveLength(1); expect(out).toContain("3 PAGE 4");
    const back = parseGedcom(out).sources; expect(back).toHaveLength(1); expect(back[0]).toMatchObject({ title: "Register", repository: "Archives Buzău", callNumber: { fond: "12", inventory: "", file: "45" } });
  });
});
