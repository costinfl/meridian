import { describe, it, expect, vi, afterEach } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import * as L from "../conclusions/researchLog.js";
import { researchSheet } from "../conclusions/researchSheet.js";
import { writeConclusion, conclusionOf } from "../conclusions/proofNotes.js";
import { deletePerson } from "../conclusions/deletePerson.js";
import { createProject, normalizeProject, displayName } from "../models/project.js";
import { derivePeopleFromFamilies } from "../models/families.js";
import { exportGedcom, parseGedcom } from "../gedcom.js";
import ResearchPart from "../components/person/ResearchPart.jsx";
import ResearchSection from "../components/evidence/ResearchSection.jsx";
import Conclusion from "../components/person/Conclusion.jsx";
import GedcomExport from "../components/GedcomExport.jsx";
import ArchivesSection, { indexLogEntry } from "../components/evidence/ArchivesSection.jsx";
import IndexMatches, { resetNotThis } from "../components/evidence/IndexMatches.jsx";

afterEach(() => { cleanup(); resetNotThis(); });

const P = (id, name, more = {}) => ({ id, name, sex: "M", spouseIds: [], birth: {}, death: {}, events: [], periods: [], groups: [], media: [], ...more });
const now = new Date(2026, 11, 26, 12);
function family() {
  const families = [{ id: "f", partner1Id: "i", partner2Id: "m", marriage: { year: 1870, verified: true }, children: [{ personId: "a", pedigree: "birth" }] }];
  const people = derivePeopleFromFamilies([P("i", "Ion Hariton", { birth: { year: 1850, verified: true } }), P("m", "Maria Hariton", { sex: "F", birth: { year: 1852 } }), P("a", "Ana Hariton", { sex: "F", birth: { year: 1875 } }), P("l", "Luca Hariton", { birth: { year: 2001 } })], families);
  return { ...createProject("T"), people, families, sources: [{ id: "s1", type: "url", title: "Săhăteni register", url: "https://example.org/r" }] };
}
const search = (p, fields) => L.saveSearch(p, { where: "Baptisms, Săhăteni", result: "todo", personIds: ["i"], ...fields }, now);
const full = () => {
  let p = L.saveQuestion(family(), { id: "q", text: "Who were Ion's parents?", personIds: ["i"] }, now);
  p = search(p, { id: "1", questionId: "q", result: "nothing", lookedAt: "2026-12-20", yearFrom: 1845, yearTo: 1855, lookedFor: "Ion's baptism", note: "1848 is missing (1847-1849)." });
  p = search(p, { id: "2", questionId: "q", where: "Tax rolls 1838", personIds: ["i", "a"] });
  return search(p, { id: "3", where: "Marriages, Buzău", personIds: ["m", "l"], result: "found" });
};
/** Components change a project held here; `box.project` is the one now. */
function hold(project, make) {
  const box = { project };
  const Held = () => { const [p, set] = useState(project); box.project = p; return make(p, (fn) => set((prev) => fn(prev))); };
  render(<Held />);
  return box;
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));

describe("the research log: rules", () => {
  it("made by the first entry; older projects open unchanged; entries are checked, in words", () => {
    const p = family();
    expect(normalizeProject(p).research).toBeUndefined();
    const next = search(p, { yearFrom: "1845", yearTo: "", personIds: ["i", "i", "nobody"], sourceId: "gone", questionId: "gone" });
    expect(next.research.questions).toEqual([]);
    expect(next.research.searches[0]).toMatchObject({ yearFrom: 1845, yearTo: null, personIds: ["i"], sourceId: null, questionId: null, lookedAt: null });
    expect(normalizeProject(next).research).toBe(next.research);
    expect(() => search(p, { where: " " })).toThrow(/where you looked/);
    expect(() => search(p, { result: "" })).toThrow(/what came of it/);
    expect(() => search(p, { yearFrom: "18x" })).toThrow(/first year/);
    expect(() => search(p, { yearFrom: 1860, yearTo: 1850 })).toThrow(/after the last/);
    expect(() => L.saveQuestion(p, { text: "" })).toThrow(/Write the question/);
    expect(() => L.saveQuestion(p, { text: "x", status: "answered" })).toThrow(/Write the answer/);
  });
  it("a place to look becomes a result: the day is kept, today unless given; back to look has none", () => {
    let p = search(family(), { id: "x" });
    p = L.saveSearch(p, { id: "x", result: "nothing" }, now);
    expect(p.research.searches[0]).toMatchObject({ result: "nothing", lookedAt: "2026-12-26", where: "Baptisms, Săhăteni" });
    p = L.saveSearch(p, { id: "x", note: "n" }, new Date(2027, 0, 1));
    expect(p.research.searches[0].lookedAt).toBe("2026-12-26");
    expect(L.saveSearch(p, { id: "x", result: "todo" }, now).research.searches[0].lookedAt).toBeNull();
    expect(L.today(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
  });
  it("Undo brings one entry back where it was and keeps what was added since; a question's searches go back under it", () => {
    const p = full(), before = p.research;
    let next = L.removeQuestion(p, "q");
    expect(next.research.searches.map((s) => s.questionId)).toEqual([null, null, null]);
    next = search(next, { id: "4" });
    next = L.restoreEntry(next, "questions", "q", before);
    expect(next.research.searches.map((s) => [s.id, s.questionId])).toEqual([["1", "q"], ["2", "q"], ["3", null], ["4", null]]);
    expect(L.restoreEntry(L.removeSearch(p, "2"), "searches", "2", before).research).toEqual(before);
    expect(L.restoreEntry(p, "searches", "3", undefined).research.searches.map((s) => s.id)).toEqual(["1", "2"]);
  });
  it("a deleted person leaves their entries; one about nobody else goes, a shared one stays", () => {
    const p = full(), next = deletePerson(p, "i", { decidedBy: "user" }).project;
    expect(next.research.questions).toEqual([]);
    expect(next.research.searches.map((s) => [s.id, s.personIds, s.questionId])).toEqual([["2", ["a"], null], ["3", ["m", "l"], null]]);
    expect(p.research.searches).toHaveLength(3);
    expect("research" in deletePerson(family(), "a", { decidedBy: "user" }).project).toBe(false);
  });
  it("a person's page has their questions with every search under them, and their other searches", () => {
    expect(L.researchOfPerson(full(), "i").searches.map((s) => s.id)).toEqual(["1", "2"]);
    expect(L.researchOfPerson(full(), "a")).toMatchObject({ questions: [], searches: [{ id: "2" }] });
  });
  it("the searches a conclusion could rest on: of the fact's person, the couple, the parent and the child; finished only", () => {
    const p = full(), of = (kind, id) => L.searchesFor(p, { kind, id }).map((s) => s.id);
    expect([of("fact", "i#birth"), of("fact", "f#marriage"), of("family", "f"), of("parent", "a>m"), of("fact", "a#birth")]).toEqual([["1"], ["3", "1"], ["3", "1"], ["3"], []]);
    const s = p.research.searches;
    expect([L.countWords([s[0]]), L.countWords([s[2]]), L.countWords([s[0], s[2]]), L.countWords([s[0], s[0]])]).toEqual(["1 search, which found nothing", "1 search", "2 searches, 1 of them found nothing", "2 searches, all of which found nothing"]);
  });
  it("other ticks make a new version, the same ones nothing; not given, they stay", () => {
    const on = { kind: "fact", id: "i#birth" };
    const p = writeConclusion(full(), on, "Because.", { searchIds: ["1"] });
    expect(conclusionOf(p, on).current.searchIds).toEqual(["1"]);
    expect(writeConclusion(p, on, "Because.", { searchIds: ["1"] })).toBe(p);
    expect(writeConclusion(p, on, "Because.")).toBe(p);
    expect(conclusionOf(writeConclusion(p, on, "Reworded."), on).current.searchIds).toEqual(["1"]);
    const none = conclusionOf(writeConclusion(p, on, "Because.", { searchIds: [] }), on);
    expect([none.current.searchIds, none.earlier[0].searchIds]).toEqual([undefined, ["1"]]);
    expect(L.conclusionsOn(p, "1")).toHaveLength(1);
  });
  it("an earlier entry for the same place, person and years is found, however the place is written (PR #66 review, b)", () => {
    const p = full(), like = (x) => L.earlierLike(p, { where: "baptisms - Sahateni", personIds: ["i", "a"], ...x }).map((s) => s.id);
    expect([like({}), like({ yearFrom: "1855", yearTo: "1870" }), like({ yearFrom: "1856" }), like({ yearTo: "1844" })]).toEqual([["1"], ["1"], [], []]);
    expect([like({ personIds: ["a"] }), like({ personIds: [] }), like({ where: "" }), like({ id: "1" }), like({ yearFrom: "18x" })]).toEqual([[], [], [], [], ["1"]]);
    let q = search(family(), { id: "a", sourceId: "s1", where: "Săhăteni register" });
    q = search(q, { id: "b", sourceId: "s1", where: "The register", result: "found" });
    expect(L.earlierLike(q, { where: "x", sourceId: "s1", personIds: ["i"] }).map((s) => s.id)).toEqual(["b", "a"]);
  });
  it("the list to print: by place, words shown as text, nothing done or answered in it", () => {
    let p = full();
    p = search(p, { where: "tax rolls 1838", personIds: ["m"], lookedFor: "<script>alert(1)</script>", note: "\"a\" & b" });
    const s = researchSheet(p, { day: "2026-12-26", nameOf: (id) => displayName(p.people.find((x) => x.id === id)) });
    expect([s.questions, s.places]).toEqual([1, 1]);
    const doc = new DOMParser().parseFromString(s.html, "text/html");
    expect(doc.querySelectorAll("script")).toHaveLength(0);
    expect(doc.body.textContent).toContain("<script>alert(1)</script>");
    expect(doc.body.textContent).toContain("\"a\" & b");
    expect(doc.body.textContent).toContain("Ion Hariton, Ana Hariton");
    expect(doc.body.textContent).not.toMatch(/1848 is missing|Marriages/);
    expect(researchSheet(p, { day: "d", nameOf: String, personId: "l" })).toMatchObject({ questions: 0, places: 0 });
  });
});

describe("the research log in GEDCOM", () => {
  it.each(["5.5.1", "7.0"])("%s: finished searches and questions as notes, only when asked; not an event band when read back", (version) => {
    const p = full(), plain = exportGedcom(p.people, { version, families: p.families });
    expect(exportGedcom(p.people, { version, families: p.families, research: null })).toBe(plain);
    const { notes, written, left } = L.researchNotes(p, ["l"]);
    expect([written, left]).toEqual([2, 1]);
    const ged = exportGedcom(p.people, { version, families: p.families, research: notes });
    expect(ged).toContain("1 NOTE Research question: Who were Ion's parents? Open.");
    expect(ged).toContain("1 NOTE Research log 2026-12-20: Baptisms, Săhăteni, 1845 to 1855. Looked for: Ion's baptism. Nothing found. 1848 is missing (1847-1849).");
    expect(ged).not.toMatch(/Tax rolls|Marriages, Buzău/);
    expect(parseGedcom(ged).people.every((x) => x.groups.length === 0)).toBe(true);
    expect(L.researchNotes(p, []).written).toBe(3);
  });
  it("the export window: off by default; entries about living people only in full", async () => {
    const p = full(), saved = [], done = vi.fn();
    render(<GedcomExport people={p.people} families={p.families} project={p} sources={[]} baseName="t" onDownload={(b) => saved.push(b)} onDone={done} onClose={() => {}} />);
    await waitFor(() => screen.getByText(/0 record images/));
    const tick = screen.getByLabelText(/Include the research log/);
    expect([tick.checked, tick.parentElement.textContent]).toEqual([false, expect.stringContaining("2 entries; 1 about living people left out")]);
    fireEvent.click(tick); fireEvent.click(screen.getByLabelText("In full"));
    expect(tick.parentElement.textContent).toContain("(3 entries;");
    click("Export"); await waitFor(() => expect(done).toHaveBeenCalled());
    expect(done.mock.calls[0][0]).toContain("3 entries of the research log");
  });
});

describe("the research log on the pages", () => {
  it("a question, a place to look for two people, what came of it, and Undo", () => {
    const box = hold(family(), (p, onChange) => <ResearchPart project={p} personId="i" onChange={onChange} />);
    click("Add a question…"); type("Question", "Who were Ion's parents?"); click("Save question");
    click("Add a search under Who were Ion's parents?");
    type("Where", "Săhăteni register"); expect(screen.getByText("One of your sources")).toBeInTheDocument();
    type("First year", "1845"); type("Last year", "1840"); type("What for", "Ion's baptism");
    fireEvent.change(screen.getByLabelText("Add a person"), { target: { value: "Ana" } }); fireEvent.keyDown(screen.getByLabelText("Add a person"), { key: "Enter" });
    click("Save"); expect(screen.getByRole("alert")).toHaveTextContent("The first year is after the last one.");
    type("Last year", "1855"); click("Save");
    const row = screen.getByTestId("research-search");
    expect(row).toHaveTextContent("Still to lookSăhăteni register, 1845–1855Ion's baptismalso for Ana Hariton");
    expect(within(row).getByRole("link")).toHaveAttribute("href", "https://example.org/r");
    click("I looked: Ion's baptism"); click("Save to the log"); expect(screen.getByRole("alert")).toHaveTextContent("Choose what came of it.");
    fireEvent.click(screen.getByLabelText("Nothing found")); type(/Day you looked/, "2026-12-20"); click("Save to the log");
    expect(box.project.research.searches[0]).toMatchObject({ result: "nothing", lookedAt: "2026-12-20", personIds: ["i", "a"], sourceId: "s1" });
    expect(screen.getByRole("status")).toHaveTextContent("Nothing found: saved to the log.");
    click("Undo"); expect(box.project.research.searches[0].result).toBe("todo");
    click("Answer: Who were Ion's parents?"); type("Answer", "Stoian and Ana"); click("Save the answer");
    expect(screen.getByTestId("research-question")).toHaveTextContent("Stoian and Ana");
    click("Delete the question Who were Ion's parents?");
    expect(screen.getByTestId("research-search")).toBeInTheDocument();
    click("Undo"); expect(box.project.research.searches[0].questionId).toBe(box.project.research.questions[0].id);
  });
  it("a new entry points out an earlier one and can still be saved; changing an entry does not", () => {
    const box = hold(full(), (p, onChange) => <ResearchPart project={p} personId="i" onChange={onChange} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add a search…" }).pop());
    expect(screen.queryByTestId("earlier-searches")).toBeNull();
    type("Where", "baptisms, sahateni"); type("First year", "1850");
    expect(screen.getByTestId("earlier-searches")).toHaveTextContent("Already in the log for this place and these years:Nothing found · 2026-12-20Baptisms, Săhăteni, 1845–1855");
    type("First year", "1860"); expect(screen.queryByTestId("earlier-searches")).toBeNull();
    type("First year", "1850"); click("Save"); expect(box.project.research.searches).toHaveLength(4);
    fireEvent.click(screen.getAllByRole("button", { name: /^Change (?!the question)/ })[0]); expect(screen.queryByTestId("earlier-searches")).toBeNull();
  });
  it("Evidence → Research log: by place, the filters, the list saved and printed", async () => {
    const saved = [], print = vi.fn();
    hold(search(full(), { id: "5", where: "tax rolls 1838", personIds: ["m"], lookedFor: "Maria" }), (p, onChange) => <ResearchSection project={p} onProjectChange={onChange} onDownload={(b, n) => saved.push(n)} print={print} />);
    expect(screen.getAllByTestId("research-place")).toHaveLength(1);   // one visit for both
    expect(within(screen.getByRole("region", { name: "Open questions" })).getAllByTestId("research-search")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Searches done" })).toHaveTextContent("Marriages, Buzău");
    expect(screen.getByTestId("research-question")).toHaveTextContent("1 place still to look");
    type("Words in the log", "buzau"); expect(screen.queryByTestId("research-place")).toBeNull(); expect(screen.getAllByTestId("research-search")).toHaveLength(1);
    click("Show all"); type("Result", "nothing"); expect(screen.getAllByTestId("research-search")).toHaveLength(1);
    click("Show all");
    fireEvent.change(screen.getByLabelText("Only for a person"), { target: { value: "Maria" } }); fireEvent.keyDown(screen.getByLabelText("Only for a person"), { key: "Enter" });
    expect(screen.getAllByTestId("research-search")).toHaveLength(2);
    click("Save or print the list…"); expect(screen.getByTestId("research-sheet")).toHaveTextContent("For Maria Hariton: 0 open questions and 1 place still to look");
    click("Print"); expect(print.mock.calls[0][0]).toContain("Research list: Maria Hariton");
    click("Save as a web page"); expect(saved).toEqual(["research-list-maria-hariton.html"]);
  });
  it("a conclusion rests on searches; deleting one asks first, and Undo brings it back under the conclusion", () => {
    const on = { kind: "fact", id: "i#birth" };
    const box = hold(full(), (p, onChange) => <><Conclusion project={p} subject={on} about="Birth" onChange={onChange} /><ResearchPart project={p} personId="i" onChange={onChange} /></>);
    click("Write a conclusion on Birth"); type("Conclusion on Birth", "No baptism survives.");
    fireEvent.click(within(screen.getByTestId("conclusion-offers")).getByRole("checkbox")); click("Save conclusion");
    click("Rests on 1 search, which found nothing"); expect(screen.getByTestId("conclusion-searches")).toHaveTextContent("1848 is missing");
    click("Delete Ion's baptism");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("A conclusion rests on this search: “No baptism survives.”");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(screen.queryByText(/Rests on/)).toBeNull(); expect(box.project.research.searches).toHaveLength(2);
    fireEvent.click(within(screen.getByTestId("person-research")).getByRole("button", { name: "Undo" }));
    expect(screen.getByText(/Rests on 1 search/)).toBeInTheDocument();
  });
});

describe("logging a search of the Archives indexes", () => {
  const manifest = async () => ({ generated_at: "2026-11-02T00:00:00Z" });
  const idx = (r) => ({ manifest, catalogue: async () => ({ counties: [] }), countyOfPlace: async () => "Buzău", estimate: async () => ({ bytes: 1, files: 1, searchable: 1 }), search: vi.fn(r) });
  const answer = (more) => ({ entries: [], total: 0, more: 0, generatedAt: "2026-11-02", privacyCutoffYear: 1925, ...more });
  const library = { copies: { listCurrent: async () => [] }, sources: { list: async () => [] }, pages: {} }, storage = { getSetting: async () => null };
  it("nothing listed proposes “nothing found”; entries, or registers not read, leave the result to you", () => {
    const q = { name: "Ion Hariton", event: "b", county: "Buzău|Prahova", place: "", yearFrom: "1845", yearTo: "1930" };
    expect(indexLogEntry(q, answer(), "i")).toMatchObject({ result: "nothing", personIds: ["i"], lookedFor: "Ion Hariton, birth / baptism, Buzău or Prahova", yearFrom: 1845, note: "Index of 2026-11-02. Nothing after 1925 is in the index." });
    expect(indexLogEntry({ ...q, yearTo: "1900" }, answer({ total: 2 }))).toMatchObject({ result: "", note: "Index of 2026-11-02. 2 entries listed." });
    expect(indexLogEntry(q, answer({ more: 3 })).result).toBe("");
  });
  it("Log this search… opens the entry filled in and saves only then", async () => {
    const box = hold(family(), (p, onChange) => <ArchivesSection library={library} storage={storage} idx={idx(async () => answer())} project={p} onProjectChange={onChange} personId="i" />);
    fireEvent.click(await screen.findByRole("button", { name: "Log this search…" }));
    expect(box.project.research).toBeUndefined();
    expect(screen.getByLabelText("Nothing found")).toBeChecked();
    click("Save to the log");
    expect(box.project.research.searches[0]).toMatchObject({ personIds: ["i"], result: "nothing", origin: "archives-index" });
    expect(screen.queryByRole("button", { name: "Log this search…" })).toBeNull();
  });
  it("Matches: one entry for everybody with nothing; not for those who could not be searched", async () => {
    const box = hold({ ...family(), people: family().people.filter((p) => p.id !== "l") }, (p, onChange) => <IndexMatches library={library} storage={storage} project={p} onProjectChange={onChange} snapshot={{}} profiles={new Map()}
      idx={idx(async ({ name }) => { if (/Ana/.test(name)) throw new Error("offline"); return answer(); })} />);
    fireEvent.click(screen.getByRole("button", { name: /Search the Archives indexes for/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Search" }));
    fireEvent.click(await screen.findByRole("button", { name: "Log “nothing found” for 2 people" }));
    expect(box.project.research.searches).toHaveLength(1);
    expect([...box.project.research.searches[0].personIds].sort()).toEqual(["i", "m"]);
  });
});
