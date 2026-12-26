import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { buildReport, reportPeople, reportTitle } from "../report.js";
import { reportHtml, familyChart } from "../reportHtml.js";
import { createProject } from "../models/project.js";
import { derivePeopleFromFamilies } from "../models/families.js";
import { writeConclusion } from "../conclusions/proofNotes.js";
import { saveQuestion, saveSearch } from "../conclusions/researchLog.js";
import { exportGedcom } from "../gedcom.js";
import ReportWindow from "../components/ReportWindow.jsx";

afterEach(() => cleanup());

const V = { verified: true };
const P = (id, name, more = {}) => ({ id, name, sex: "M", spouseIds: [], birth: {}, death: {}, events: [], periods: [], groups: [], media: [], ...more });
const kid = (personId, more) => ({ personId, pedigree: "birth", ...more });
/** Stoian + Ana → Ion (+ Maria → Toma, Zoe adopted; + Elena → Radu); Toma + Livia (living) → Luca (living). */
function family() {
  const families = [
    { id: "f0", partner1Id: "s", partner2Id: "a", children: [kid("i")] },
    { id: "f1", partner1Id: "i", partner2Id: "m", marriage: { year: 1870, place: "Buzău", ...V }, children: [kid("z", { adoptedBy: "both" }), kid("t")] },
    { id: "f2", partner1Id: "i", partner2Id: "e", marriage: { year: 1890 }, children: [kid("r")] },
    { id: "f3", partner1Id: "t", partner2Id: "l", marriage: { year: 1999, place: "Secretville", ...V }, children: [kid("u")] },
  ];
  const people = derivePeopleFromFamilies([
    P("i", "Ion Hariton", { birth: { year: 1850, month: 3, day: 12, calendar: "gregorian", place: "Săhăteni", sourceId: "s1", ...V }, death: { year: 1920 }, events: [{ id: "e1", label: "Buys <b>land</b>", type: "note", year: 1880, note: "By lot.\n<script>alert(1)</script>" }], portrait: { sourceId: "pic", x: 0.5, y: 0.5, r: 0.4 } }),
    P("s", "Stoian Hariton", { birth: { year: 1820, ...V } }), P("a", "Ana Hariton", { sex: "F" }), P("m", "Maria Hariton", { sex: "F" }), P("e", "Elena Hariton", { sex: "F" }),
    P("t", "Toma Hariton", { birth: { year: 1875 }, death: { year: 1950 } }), P("z", "Zoe Hariton", { sex: "F", birth: { year: 1872 } }), P("r", "Radu Hariton", { birth: { year: 1891 } }),
    P("l", "Livia Secret", { sex: "F", living: "yes", birth: { year: 1970, place: "Secretville" }, portrait: { sourceId: "pic", x: 0.5, y: 0.5, r: 0.4 } }), P("u", "Luca Secret", { living: "yes", birth: { year: 2001, ...V } }),
  ], families);
  return { ...createProject("T"), people, families, sources: [{ id: "s1", title: "Parish book", type: "text", librarySourceId: "L1" }, { id: "s2", title: "Family letters", type: "text", repository: "At home" }, { id: "pic", title: "Wedding", type: "image", blobKey: "b" }] };
}
const cite = (over) => ({ sourceId: "L1", page: "f. 12", text: "Ion, născut", recordId: "R1", imageKey: "k1", ...over });
const evidence = (over = {}) => ({ sources: [{ id: "L1", title: "Parish book", repository: "Archives Buzău", reference: "fond 3", citation: "" }], factCitations: { "i#birth": [cite()] }, linkedRecords: {}, images: [{ key: "k1", pageId: "p1", box: null, title: "Parish book, f. 12" }], ...over });
const make = (project, opts = {}, ev = null) => buildReport(project, ev, { rootId: "i", day: "2026-12-26", title: "R", ...opts });
const ids = (r) => r.people.map((p) => p.id);
const page = (r, o) => reportHtml(r, o);
const doc = (html) => new DOMParser().parseFromString(html, "text/html");

describe("a printable report: who is in it", () => {
  it("only them, their ancestors, their descendants, up to a generation; numbered from the nearest", () => {
    const p = family();
    expect(ids(make(p))).toEqual(["i"]);
    expect(ids(make(p, { rootId: "t", scope: "ancestors", living: "full" }))).toEqual(["t", "i", "m", "s", "a"]);
    expect(ids(make(p, { rootId: "t", scope: "ancestors", generations: 1 }))).toEqual(["t", "i", "m"]);
    const d = make(p, { scope: "descendants", living: "full" });
    expect(d.people.map((x) => [x.no, x.id, x.relation])).toEqual([[1, "i", ""], [2, "z", "adopted child"], [3, "t", "child"], [4, "r", "child"], [5, "u", "grandchild"]]);
    expect(reportTitle("Ion", "ancestors")).toBe("The ancestors of Ion");
  });
  it("once each when reached twice, a loop ends, and it stops at the limit and says so", () => {
    const loop = [P("x", "X", { fatherId: "y" }), P("y", "Y", { fatherId: "x" })];
    expect(reportPeople(loop, "x", { scope: "ancestors", generations: 30 }).list.map((x) => x.id)).toEqual(["x", "y"]);
    const cousins = [P("g", "G"), P("b", "B", { fatherId: "g" }), P("c", "C", { sex: "F", fatherId: "g" }), P("k", "K", { fatherId: "b", motherId: "c" })];
    expect(reportPeople(cousins, "k", { scope: "ancestors" }).list.map((x) => x.id)).toEqual(["k", "b", "c", "g"]);
    const many = [P("i", "I"), ...Array.from({ length: 400 }, (_, n) => P(`c${n}`, `C${n}`, { fatherId: "i" }))];
    const r = make({ ...createProject("T"), people: many, families: [] }, { scope: "descendants", living: "full" });
    expect([r.people.length, r.left]).toEqual([300, 101]);
    expect(page(r)).toContain("The report stops at 300 people; 101 more are not in it.");
    expect(reportPeople(many, "nobody").list).toEqual([]);
  });
});

describe("a printable report: what it says", () => {
  it("facts in order with your words; not verified said by the rule of the GEDCOM export, or left out", () => {
    const p = family(), ev = evidence({ factCitations: { "i#death": [cite()], "i#event:e1": [cite({ contradicts: true })] } });
    const facts = make(p, {}, ev).people[0].facts;
    expect(facts.map((f) => [f.label, f.state])).toEqual([["Birth", ""], ["Marries Maria Hariton", ""], ["Buys <b>land</b>", "not verified"], ["Marries Elena Hariton", "not verified"], ["Death", ""]]);
    expect(facts[0]).toMatchObject({ when: "12 March 1850", place: "Săhăteni" });
    const only = make(p, { unverified: false }, ev);
    expect(only.people[0].facts.map((f) => f.label)).toEqual(["Birth", "Marries Maria Hariton", "Death"]);
    expect(only.people[0].unions.map((u) => u.said)).toEqual([["married 1870 in Buzău"], []]);
    // the same facts go into GEDCOM
    const ged = exportGedcom(p.people, { families: p.families, evidence: ev });
    expect([/2 DATE 1920/.test(ged), /Buys/.test(ged), /2 DATE 1890/.test(ged)]).toEqual([true, false, false]);
    expect(page(make(p, {}, ev))).toContain("Note 2 contradicts this fact.");
  });
  it("source notes: numbered as they are met, one number for one citation, each number has its note", () => {
    const p = family(); p.people.find((x) => x.id === "i").events[0].citations = [{ sourceId: "s2", page: "letter 4", text: "land" }];
    const linked = { i: [{ recordId: "R1", kind: "baptism", kindLabel: "baptism", linkedPersonIds: ["i"], citation: cite() }, { recordId: "R2", kind: "death", years: [1920, 1920], linkedPersonIds: ["i"], citation: cite({ recordId: "R2", page: "f. 90", text: "Ion, mort", imageKey: null }) }, { recordId: "R3", kind: "census", kindLabel: "census", linkedPersonIds: ["i"], citation: cite({ recordId: "R3", page: "f. 40", text: "Ion, head" }) }] };
    const r = make(p, {}, evidence({ linkedRecords: linked, factCitations: { "i#birth": [cite()], "f1#marriage": [cite()] } }));
    // the project's own bare citation of the parish book is the record's; the record of the birth is cited twice
    expect(r.people[0].facts.map((f) => f.refs.map((x) => x.n))).toEqual([[1], [1], [2], [], [3]]);
    expect(r.notes.map((n) => [n.title, n.details, n.text])).toEqual([["Parish book", ["Archives Buzău", "fond 3", "f. 12"], "Ion, născut"], ["Family letters", ["At home", "letter 4"], "land"], ["Parish book", ["Archives Buzău", "fond 3", "f. 90"], "Ion, mort"], ["Parish book", ["Archives Buzău", "fond 3", "f. 40"], "Ion, head"]]);
    expect(r.people[0].records.map((x) => [x.kind, x.refs[0].n])).toEqual([["census", 4]]);
    const d = doc(page(r, { images: true, pictures: new Map([["image|k1", "data:image/jpeg;base64,AA"]]) }));
    for (const a of d.querySelectorAll("a[href^='#']")) expect(d.querySelector(a.getAttribute("href"))).toBeTruthy();
    expect(d.querySelector("figcaption").textContent).toBe("Notes 1, 4: Parish book, f. 12");
  });
  it("family: birth and adoptive parents, each marriage with its children, numbers of those with a section", () => {
    const html = doc(page(make(family(), { scope: "descendants" }))).querySelector("#p1").textContent;
    expect(html).toMatch(/Father: Stoian Hariton, b\. 1820.*Mother: Ana Hariton.*Partner: Maria Hariton; married 1870 in Buzău.*Zoe Hariton, b\. 1872 \(2\), adopted.*Toma Hariton, 1875–1950 \(3\).*Partner: Elena Hariton; married 1890 \(not verified\).*Radu Hariton, b\. 1891 \(4\)/s);
    expect(page(make(family()))).toContain("The years beside names"); expect(page(make(family(), { unverified: false }))).not.toContain("The years beside names");
    expect(doc(page(make(family(), { rootId: "z" }))).body.textContent).toContain("Adoptive father: Ion Hariton");
  });
  it("conclusions with the searches they rest on, on a fact and on a parent; the research log when asked", () => {
    let p = saveSearch(family(), { id: "q1", where: "Baptisms", result: "nothing", personIds: ["i"], lookedAt: "2026-12-20", yearFrom: 1849, yearTo: 1851 });
    p = saveSearch(p, { id: "q2", where: "Letters of the Secret house", result: "found", personIds: ["i", "l"], lookedAt: "2026-12-21" });
    p = saveSearch(p, { id: "q3", where: "Tax rolls", result: "todo", personIds: ["i"] });
    p = saveQuestion(p, { id: "Q", text: "Where was he born?", personIds: ["i"] });
    p = writeConclusion(p, { kind: "fact", id: "i#birth" }, "The book is clear.", { searchIds: ["q1", "q2"] });
    p = writeConclusion(p, { kind: "parent", id: "i>s" }, "Named in the deed.");
    const text = doc(page(make(p))).body.textContent;
    expect(text).toContain("Conclusion. The book is clear.Rests on 1 search, which found nothing:Baptisms, 1849–1851. Nothing found, 2026-12-20.");
    expect(text).toContain("Named in the deed.");
    expect(text).not.toMatch(/Where was he born|Secret|Tax rolls/);
    const log = doc(page(make(p, { research: true }))).body.textContent;
    expect(log).toContain("Where was he born? Open."); expect(log).not.toMatch(/Secret|Tax rolls/);
    expect(doc(page(make(p, { research: true, living: "full" }))).body.textContent).toContain("Letters of the Secret house");
  });
  const row = (over) => ({ recordId: "R7", kind: "baptism", state: "open", conflict: true, claims: [{ kind: "date", text: "2 mai <1853>", conflict: true }, { kind: "place", text: "Buzău", conflict: false }], source: "Parish book", page: "9", ...over });
  const open = [{ personId: "i", facts: [{ ref: "i#birth", rows: [row(), row({ recordId: "R8", state: "settled" })] }], parents: [{ ref: { id: "i>a" }, slot: "mother", otherName: "Ioana", recordId: "R7", kind: "baptism", source: "Parish book", page: "9" }] },
    { personId: "m", facts: [{ ref: "f1#marriage", rows: [row({ recordId: "R6", kind: "age", claims: [] })] }], parents: [] }];
  it("conflicts not settled: said under the fact and the parent with their note, or only counted", () => {
    const linked = { i: [{ recordId: "R7", kind: "birth", years: [1850, 1850], kindLabel: "baptism", linkedPersonIds: ["i"], citation: cite({ recordId: "R7", page: "f. 9", text: "Ion, 1853" }) }] }, ev = evidence({ linkedRecords: linked });
    const r = make(family(), { conflicts: open }, ev), text = doc(page(r)).body.textContent;
    expect(r.conflicts).toBe(3);   // the marriage counts too, though listed under the other partner
    expect(r.people[0].facts[0].refs.map((x) => x.n)).toEqual([2]);   // it is not cited as if it agreed
    expect(text).toContain("Not settled: a baptism record says 2 mai <1853>.[1]"); expect(text).toContain("Not settled: a baptism record names Ioana as the mother.[1]"); expect(text).toContain("Not settled: an age record disagrees (Parish book, page 9).");
    expect(text).toContain("can come from facts that are not verified or not settled.");
    const off = make(family(), { conflicts: open, disputed: false }, ev);
    expect(off.conflicts).toBe(3); expect(page(off)).not.toMatch(/[Nn]ot settled/);
  });
  it("a record in conflict that is about a living person too: that it disagrees, without its words", () => {
    const c = cite({ recordId: "R7", page: "secret page", pageOnly: "page 3", text: "Livia, secret" }), ev = evidence({ linkedRecords: { l: [{ recordId: "R7", kind: "census", linkedPersonIds: ["l"], citation: c }] } });
    const html = (living) => page(make(family(), { conflicts: open, living }, ev));
    for (const living of ["living", "omit"]) { expect(html(living)).toContain("Not settled: a baptism record disagrees."); expect(html(living)).not.toMatch(/1853|Ioana/); }
    expect(html("full")).toContain("Ioana");
  });
  it("each person on a new page only when asked, and with more than one", () => {
    const many = make(family(), { scope: "descendants" });
    expect(page(many)).not.toContain('class="paged"'); expect(page(many, { paged: true })).toContain('<body class="paged">'); expect(page(make(family()), { paged: true })).not.toContain('class="paged"');
  });
  it("typed words are text: no script, no markup, nothing loaded from elsewhere", () => {
    const html = page(make(family(), { title: "<img src=x>", by: "A & B" }), { pictures: new Map([["portrait|i", "data:image/jpeg;base64,AA"]]) }), d = doc(html);
    expect(d.querySelectorAll("script, link, iframe, #p1 b")).toHaveLength(0);
    expect(d.querySelector("h1").textContent).toBe("<img src=x>");
    expect(d.body.textContent).toContain("<script>alert(1)</script>");
    expect([...d.querySelectorAll("img")].map((x) => x.getAttribute("src"))).toEqual(["data:image/jpeg;base64,AA"]);
    expect(d.querySelector("meta[http-equiv]").getAttribute("content")).toContain("default-src 'none'");
  });
  it("the chart: everybody has a box, many children in rows of four; nothing for somebody alone", () => {
    const names = (r) => [...doc(`<body>${familyChart(r)}</body>`).querySelectorAll("rect")].length;
    expect(names(make(family()).people[0])).toBe(8);   // two parents, himself, two partners, three children
    expect(names(make(family(), { rootId: "t" }).people[0])).toBe(7);   // two grandparents, two parents, himself, a partner and a child as "Living"
    const p = { ...make(family()).people[0] }; p.chart = { ...p.chart, children: Array.from({ length: 9 }, (_, i) => ({ name: `Child ${i} with a very long name indeed Hariton`, life: "" })) };
    expect(names(p)).toBe(14);
    p.chart = { parents: [null, null], grandparents: [null, null, null, null], partners: [], children: [] };
    expect(familyChart(p)).toBe("");
  });
});

describe("a printable report: living people", () => {
  const withRecords = () => evidence({ linkedRecords: { l: [{ recordId: "R9", kind: "birth", linkedPersonIds: ["l"], citation: cite({ recordId: "R9", page: "secret page", text: "Livia, secret", imageKey: "k9" }) }] }, factCitations: { "t#birth": [cite({ recordId: "R9", page: "secret page", pageOnly: "page 3", text: "Livia, secret", imageKey: "k9" })] }, images: [{ key: "k9", pageId: "p9", box: null, title: "Secret image" }] });
  it.each(["living", "omit"])("%s: nothing of theirs is anywhere in it", (living) => {
    let p = saveSearch(family(), { where: "The Secret house", result: "found", personIds: ["t", "u"] });
    p = writeConclusion(p, { kind: "family", id: "f3" }, "The Secret wedding."); p = writeConclusion(p, { kind: "parent", id: "u>t" }, "A secret son.");
    const r = make(p, { scope: "descendants", living, research: true }, withRecords()), html = page(r, { images: true, pictures: new Map([["image|k9", "data:,x"], ["portrait|l", "data:,y"]]) });
    expect(html).not.toMatch(/secret|Livia|Luca|1999|1970|2001|data:,/i);
    expect([r.withheld, r.images]).toEqual([2, []]);
    expect(html).toContain("Details of living people are left out.");
    expect(/Partner:<\/span> Living/.test(html)).toBe(living === "living");
  });
  it("in full, everything; about a living person only in full", () => {
    const html = page(make(family(), { scope: "descendants", living: "full" }, withRecords()));
    for (const w of ["Livia Secret", "Luca Secret", "1999", "secret page"]) expect(html).toContain(w);
    expect(make(family(), { rootId: "l" })).toMatchObject({ rootWithheld: true, people: [] });
    expect(ids(make(family(), { rootId: "l", living: "full" }))).toEqual(["l"]);
  });
});

describe("the report window", () => {
  beforeEach(() => { vi.stubGlobal("createImageBitmap", async () => ({ width: 10, height: 10 })); URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {}; });
  afterEach(() => vi.unstubAllGlobals());
  const open = (props = {}) => {
    const saved = [], print = vi.fn();
    const pic = async () => ({ bytes: new Uint8Array([1]), mimeType: "image/jpeg" });
    render(<ReportWindow project={family()} personId="i" loadEvidence={async () => evidence()} loadConflicts={async () => [{ personId: "i", facts: [{ ref: "i#birth", rows: [{ recordId: "R7", kind: "census", state: "open", conflict: false, claims: [] }] }], parents: [] }, { personId: "m", facts: [{ ref: "m#birth", rows: [] }], parents: [] }]} loadImage={pic} loadPortrait={pic} onDownload={(b, n) => saved.push(n)} onClose={() => {}} print={print} {...props} />);
    return { saved, print, says: () => screen.getByTestId("report-says").textContent };
  };
  it("says what is in it, takes the pictures along, prints and saves what is shown", async () => {
    const { saved, print, says } = open();
    await waitFor(() => expect(screen.getByRole("button", { name: "Print" })).toBeEnabled());
    expect(says()).toContain("1 person, 1 source note"); await waitFor(() => expect(says()).toContain("1 conflict between records"));
    await waitFor(() => { fireEvent.click(screen.getByRole("button", { name: "Print" })); expect(print.mock.calls.at(-1)[0]).toContain('alt="Portrait of Ion Hariton"'); });
    expect(print.mock.calls.at(-1)[0]).not.toContain("Images of the records");
    fireEvent.click(screen.getByLabelText("Images of the records (1)"));
    await waitFor(() => { fireEvent.click(screen.getByRole("button", { name: "Print" })); expect(print.mock.calls.at(-1)[0]).toContain("Images of the records"); });
    fireEvent.click(screen.getByLabelText("Them and their descendants"));
    expect(screen.getByLabelText("Title")).toHaveValue("The descendants of Ion Hariton");
    await waitFor(() => expect(says()).toContain("4 people"));
    const printed = async (yes, no) => waitFor(() => { fireEvent.click(screen.getByRole("button", { name: "Print" })); const h = print.mock.calls.at(-1)[0]; expect(h).toContain(yes); expect(h).not.toContain(no); });
    await printed("a census record disagrees", 'class="paged"');
    fireEvent.click(screen.getByLabelText("Conflicts not settled (1)")); fireEvent.click(screen.getByLabelText("Each person on a new page"));
    await printed('class="paged"', "a census record disagrees"); expect(says()).toContain("The report does not mention it.");
    fireEvent.change(screen.getByLabelText("Prepared by"), { target: { value: "C. F." } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a web page" })); expect(saved).toEqual(["the-descendants-of-ion-hariton.html"]);
  });
  it("a picture that cannot be read is left out and counted; a living person asks for In full", async () => {
    const { says } = open({ loadPortrait: async () => { throw new Error("gone"); } });
    await waitFor(() => expect(says()).toContain("1 picture could not be read and is left out."));
    cleanup();
    const b = open({ personId: "l" });
    await waitFor(() => expect(b.says()).toContain("Livia Secret counts as living"));
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("In full")); await waitFor(() => expect(b.says()).toContain("1 person"));
  });
});
