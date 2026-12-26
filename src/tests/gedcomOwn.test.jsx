import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { exportGedcom, parseGedcom, mergeGedcomImport } from "../gedcom.js";
import { createEvent, createPeriod, createGroup, createProject } from "../models/project.js";
import { withFamilies, buildFamilies } from "../models/families.js";
import { writeConclusion, removeConclusion, conclusionOf, currentConclusions } from "../conclusions/proofNotes.js";
import { portraitOffers } from "../gedcomPortraits.js";
import { portraitOf } from "../models/portrait.js";
import JSZip from "jszip";
import { gedcomPackage } from "../gedcomZip.js";
import { withholdLiving } from "../gedcomLiving.js";
import GedcomExport from "../components/GedcomExport.jsx";
import ImportPortraits from "../components/ImportPortraits.jsx";
import Conclusion from "../components/person/Conclusion.jsx";

// Meridian's own conclusions read back from GEDCOM (PR #63 review, a), and the pictures of people offered as portraits
// (PR #62 review, b), 2026-12-25
const empty = () => ({ ...createProject("Back"), people: [], families: [], proofNotes: [] });
const P = (id, name, more = {}) => ({ id, name, sex: "U", birth: {}, death: {}, events: [], periods: [], groups: [], media: [], spouseIds: [], fatherId: null, motherId: null, ...more });
const V = { verified: true };
function family() {
  const people = [
    P("t1", "Ion Hariton", { sex: "M", birth: { year: 1820, ...V }, death: { year: 1890, ...V }, spouseIds: ["t2"], events: [createEvent({ year: 1860, label: "Land", note: "By lot.", ...V })],
      periods: [createPeriod({ start: 1850, end: 1860, label: "Mayor", note: "Twice.", ...V })], groups: [createGroup({ start: 1853, end: 1856, label: "War", note: "At sea. Then home", ...V }), createGroup({ start: 1870, end: 1871, label: "School", ...V })] }),
    P("t2", "Elena Hariton (b. Dobre)", { sex: "F", spouseIds: ["t1"] }), P("a", "Radu Hariton", { fatherId: "t1", motherId: "t2" }), P("b", "Radu Hariton", { fatherId: "t1", motherId: "t2", birth: { year: 1852, ...V } }), P("c", "Ana Ene (b. Hariton)", { fatherId: "t1", motherId: "t2" }),
  ];
  const fams = buildFamilies(people).map((f) => ({ ...f, marriage: { year: 1845, note: "In church.", ...V } }));
  let p = withFamilies({ ...empty(), people }, fams);
  const [ion] = people, fam = p.families[0].id;
  const say = (kind, id, text) => { p = writeConclusion(p, { kind, id }, text); };
  say("fact", "t1#birth", "Two papers: 1820.\nThe third is a copy."); say("fact", "t1#death", `Long. ${"word ".repeat(120)}end`); say("fact", `t1#event:${ion.events[0].id}`, "The deed says so."); say("fact", `t1#period:${ion.periods[0].id}`, "Seen in the minutes.");
  say("fact", `t1#group:${ion.groups[0].id}`, "From the roll. Conclusive"); say("fact", `t1#group:${ion.groups[1].id}`, "By the diploma."); say("fact", `${fam}#marriage`, "The register wins.");
  say("parent", "a>t1", "The elder Radu."); say("parent", "b>t2", "The younger: note (b. 1852) kept."); say("parent", "c>t2", "Elena, not Maria."); say("family", fam, "Lived together from 1844.");
  return p;
}
const write = (p, version = "5.5.1") => exportGedcom(p.people, { families: p.families, version, conclusions: currentConclusions(p) });

describe("Meridian's conclusions read back", () => {
  it.each(["5.5.1", "7.0"])("GEDCOM %s: on every kind of fact, on parents (two children of one name too) and the couple; the facts' own notes stay", (version) => {
    const p = family(), read = parseGedcom(write(p, version)), r = mergeGedcomImport(empty(), read), q = r.project, said = currentConclusions(q);
    expect(r.addedConclusions).toBe(11);
    expect([...said.values()].sort()).toEqual([...currentConclusions(p).values()].sort());
    const ion = q.people.find((x) => x.name === "Ion Hariton"), elena = q.people.find((x) => x.name.startsWith("Elena")), kids = q.people.filter((x) => x.name === "Radu Hariton"), f = q.families[0];
    expect(said.get(`parent|${kids.find((k) => !k.birth.year).id}>${ion.id}`)).toBe("The elder Radu.");
    expect(said.get(`parent|${kids.find((k) => k.birth.year).id}>${elena.id}`)).toBe("The younger: note (b. 1852) kept.");
    expect([said.get(`family|${f.id}`), said.get(`fact|${f.id}#marriage`)]).toEqual(["Lived together from 1844.", "The register wins."]);
    expect([ion.events[0].note, ion.periods[0].note, ion.groups.map((g) => g.note), f.marriage.note, ion.birth.note]).toEqual(["By lot.", "Twice.", ["At sea. Then home", ""], "In church.", undefined]);
    expect(said.get(`fact|${ion.id}#group:${ion.groups[0].id}`)).toBe("From the roll. Conclusive");
    expect(q.proofNotes.every((n) => n.origin === "gedcom")).toBe(true);
    expect(read.skipped.tags.NOTE).toBeUndefined();
    // written out again, the same file; read again, nothing twice
    const verified = { ...q, people: q.people.map((x) => ({ ...x, birth: x.birth.year ? { ...x.birth, ...V } : x.birth, death: x.death.year ? { ...x.death, ...V } : x.death, events: x.events.map((e) => ({ ...e, ...V })), periods: x.periods.map((e) => ({ ...e, ...V })), groups: x.groups.map((e) => ({ ...e, ...V })) })), families: q.families.map((x) => ({ ...x, marriage: { ...x.marriage, ...V } })) };
    expect(currentConclusions(mergeGedcomImport(empty(), parseGedcom(write(verified, version))).project).size).toBe(11);
    expect(mergeGedcomImport(q, parseGedcom(write(p, version))).addedConclusions).toBe(0);
  });
  it("what the project says stays: a reworded or removed one, and the facts of people already here", () => {
    const ged = write(family()), first = mergeGedcomImport(empty(), parseGedcom(ged)).project, s = { kind: "family", id: first.families[0].id };
    for (const mine of [writeConclusion(first, s, "Mine."), removeConclusion(first, s)]) {
      const again = mergeGedcomImport(mine, parseGedcom(ged)).project;
      expect(conclusionOf(again, s)).toEqual(conclusionOf(mine, s));
    }
    // a file read before this was possible: the ties get theirs, the facts already here are left
    const r = mergeGedcomImport({ ...first, proofNotes: [] }, parseGedcom(ged));
    expect(r.addedConclusions).toBe(4);
    expect(r.project.proofNotes.every((n) => n.subjects[0].kind !== "fact")).toBe(true);
  });
  it("saved again by another program: read too, in place or as note records; other notes stay notes (PR #65 review, a)", () => {
    const ged = write(family()).replace("1 SOUR MERIDIAN", "1 SOUR OTHER"), texts = (g) => parseGedcom(g).conclusions.map((c) => c.text).sort();
    expect(texts(ged)).toHaveLength(11);
    // every note as a record of its own, as many programs write them
    let n = 0; const recs = [];
    const lines = ged.split("\n"), out = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(\d) NOTE (.*)$/); if (!m) { out.push(lines[i]); continue; }
      out.push(`${m[1]} NOTE @N${++n}@`); recs.push(`0 @N${n}@ NOTE ${m[2]}`);
      while (/^\d CON[CT]/.test(lines[i + 1])) recs.push(lines[++i].replace(/^\d/, "1"));
    }
    const byRecord = parseGedcom([...out.slice(0, -1), ...recs, "0 TRLR"].join("\n"));
    expect(byRecord.conclusions.map((c) => c.text).sort()).toEqual(texts(ged));
    expect([byRecord.people[0].events[0].note, byRecord.skipped.records.NOTE]).toEqual(["By lot.", undefined]);
    const plain = parseGedcom("0 HEAD\n1 SOUR OTHER\n0 @I1@ INDI\n1 NAME Ion /Popa/\n1 EVEN Land\n2 DATE 1860\n2 NOTE In conclusion: sold.\n0 @F1@ FAM\n1 HUSB @I1@\n1 NOTE Conclusion on the house: sold.");
    expect([plain.conclusions, plain.people[0].events[0].note]).toEqual([[], "In conclusion: sold."]);
  });
  it("a tie that could be two children's is left unread", () => {
    const ged = write(family());
    const old = parseGedcom(ged.replace(/, child \d of the family/g, ""));   // as written before 2026-12-25
    expect(old.conclusions.filter((c) => c.on.childId)).toHaveLength(1);
    expect(old.skipped.tags.NOTE).toBe(2);
  });
  it("says where it came from", () => {
    const p = writeConclusion(empty(), { kind: "family", id: "f" }, "So.", { origin: "gedcom" });
    render(<Conclusion project={p} subject={{ kind: "family", id: "f" }} about="x" onChange={() => {}} />);
    expect(screen.getByTestId("conclusion")).toHaveTextContent(/from a GEDCOM file, \d{4}-\d\d-\d\d/);
    cleanup();
  });
});

describe("pictures of people as portraits", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  const bytes = (n) => new Uint8Array([n]);
  const project = () => ({ ...empty(), people: [P("i", "Ion Hariton"), P("e", "Elena Hariton"), P("h", "Has One", { portrait: { sourceId: "s" } })], sources: [] });
  const own = [{ path: "./media/ion%201.jpg", label: "Ion Hariton", personId: "x" }, { path: "media/ion2.png", label: "At the fair", personId: "x" }, { path: "media/e.webp", label: "Elena Hariton", personId: "e" }, { path: "media/e.tif", label: "", personId: "e" },
    { path: "media/h.jpg", label: "", personId: "h" }, { path: "media/fam.jpg", label: "Family" }, { path: "media/gone.jpg", label: "", personId: "e" }];
  const media = [["media/ion 1.jpg", 1], ["media/ion2.png", 2], ["media/e.webp", 3], ["media/e.tif", 4], ["media/h.jpg", 5], ["media/fam.jpg", 6]].map(([path, n]) => ({ path, bytes: bytes(n) }));
  const offers = (p = project()) => portraitOffers({ ownMedia: own, media, project: p, idHere: (id) => (id === "x" ? "i" : id), blobKeys: new Map([["media/ion 1.jpg", "doc_1"]]) });
  it("only what is in the file, can be shown, and is of a person without a portrait", () => {
    expect(offers().map((o) => [o.name, o.pictures.map((x) => [x.title, x.fileName, x.blobKey])])).toEqual([
      ["Elena Hariton", [["Photo of Elena Hariton", "e.webp", null]]], ["Ion Hariton", [["Photo of Ion Hariton", "ion 1.jpg", "doc_1"], ["At the fair", "ion2.png", null]]]]);
  });
  function Page({ storage, onClose, seen }) {
    const [p, set] = React.useState(project); seen.now = p; const [o] = React.useState(() => offers());
    return <ImportPortraits offers={o} project={p} storage={storage} onChange={set} onClose={onClose} />;
  }
  it("one click sets it, nothing is set before; another replaces it, Undo takes it and its source back", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    const storage = { saveBlob: vi.fn(async () => {}) }, onClose = vi.fn(), seen = {};
    render(<Page storage={storage} onClose={onClose} seen={seen} />);
    expect(seen.now.sources).toEqual([]);
    const row = within(screen.getByRole("listitem", { name: "Ion Hariton" }));
    fireEvent.click(row.getByRole("button", { name: "Use ion 1.jpg as the portrait of Ion Hariton" }));
    await row.findByText(/Portrait set/);
    expect(storage.saveBlob).not.toHaveBeenCalled();   // stored already, as a document
    expect(portraitOf(seen.now.sources, seen.now.people[0])).toMatchObject({ source: { blobKey: "doc_1", title: "Photo of Ion Hariton", linkedPersonIds: ["i"] }, frame: { x: 0.5, y: 0.5, r: 0.5 } });
    expect(seen.now.people[1].portrait).toBeUndefined();
    fireEvent.click(row.getByRole("button", { name: "Use ion2.png as the portrait of Ion Hariton" }));
    await waitFor(() => expect(seen.now.sources.map((s) => s.title)).toEqual(["At the fair"]));
    expect(storage.saveBlob).toHaveBeenCalledTimes(1);
    fireEvent.click(await row.findByRole("button", { name: "Undo the portrait of Ion Hariton" }));
    expect([seen.now.people[0].portrait, seen.now.sources]).toEqual([undefined, []]);
    fireEvent.click(screen.getByRole("button", { name: "Not now" })); expect(onClose).toHaveBeenCalled();
  });
  it.each(["5.5.1", "7.0"])("GEDCOM %s: a portrait goes out cut to its frame, not that of a living person withheld, and is offered when read back (PR #65 review, b)", async (version) => {
    const src = { id: "s", type: "image", blobKey: "b", title: "Wedding, with Maria" }, face = { sourceId: "s", x: 0.3, y: 0.4, r: 0.1 };
    const people = [P("i", "Ion Hariton", { birth: { year: 1850, ...V }, portrait: face }), P("e", "Elena Hariton (b. Dobre)", { birth: { year: 1860, ...V }, portrait: face }), P("l", "Ana Hariton", { birth: { year: 2001 }, portrait: face }), P("g", "Gone", { portrait: { ...face, sourceId: "none" } })];
    const loadPortrait = vi.fn(async ({ person }) => (person.id === "e" ? null : { bytes: bytes(9), mimeType: "image/jpeg" }));
    const pack = (mode) => gedcomPackage({ ...withholdLiving({ people }, ["l"], mode), sources: [src], version, withPortraits: true, loadPortrait, baseName: "t" });
    const out = await pack("living");
    expect(out).toMatchObject({ portraits: 1, missingPortraits: 1, images: 0, fileName: version === "7.0" ? "t.gdz" : "t.zip" });
    expect(loadPortrait.mock.calls.map(([x]) => [x.person.id, x.frame])).toEqual([["i", { x: 0.3, y: 0.4, r: 0.1 }], ["e", { x: 0.3, y: 0.4, r: 0.1 }]]);
    const zip = await JSZip.loadAsync(out.bytes), ged = await zip.file(version === "7.0" ? "gedcom.ged" : "t.ged").async("string");
    expect(Object.keys(zip.files).filter((f) => f.endsWith(".jpg"))).toEqual(["media/portrait-Ion-Hariton.jpg"]);
    expect(ged).not.toMatch(/Wedding|Ana/);
    const read = parseGedcom(ged), back = portraitOffers({ ownMedia: read.ownMedia, media: [{ path: "media/portrait-Ion-Hariton.jpg", bytes: bytes(9) }], project: { people: read.people } });
    expect(back.map((o) => [o.name, o.pictures[0].title])).toEqual([["Ion Hariton", "Photo of Ion Hariton"]]);
    expect(await pack("full")).toMatchObject({ portraits: 2 });
    expect(await gedcomPackage({ people, sources: [src], version, baseName: "t" })).toMatchObject({ fileName: "t.ged", portraits: 0 });
  });
  it("the export window counts the portraits that go out and lets them stay", async () => {
    const people = [P("i", "Ion Hariton", { birth: { year: 1850, ...V }, portrait: { sourceId: "s", x: 0.5, y: 0.5, r: 0.5 } }), P("l", "Ana Hariton", { birth: { year: 2001 }, portrait: { sourceId: "s", x: 0.5, y: 0.5, r: 0.5 } })], saved = [], done = vi.fn();
    const show = () => render(<GedcomExport people={people} sources={[{ id: "s", type: "image", blobKey: "b" }]} baseName="t" loadPortrait={async () => ({ bytes: bytes(1), mimeType: "image/jpeg" })} onDownload={(b, n) => saved.push(n)} onDone={done} onClose={() => {}} />);
    show();
    await waitFor(() => expect(screen.getByTestId("gedcom-counts")).toHaveTextContent("0 record images · 1 portrait"));
    fireEvent.click(screen.getByLabelText("In full")); expect(screen.getByTestId("gedcom-counts")).toHaveTextContent("2 portraits");
    fireEvent.click(screen.getByRole("button", { name: "Export" })); await waitFor(() => expect(saved).toEqual(["t.zip"]));
    expect(done).toHaveBeenCalledWith("Exported GEDCOM 5.5.1, 2 portraits");
    cleanup(); show(); await waitFor(() => screen.getByLabelText(/Include the portraits/)); fireEvent.click(screen.getByLabelText(/Include the portraits/));
    fireEvent.click(screen.getByRole("button", { name: "Export" })); await waitFor(() => expect(saved).toEqual(["t.zip", "t.ged"]));
  });
  it("a picture the browser cannot show, and a full disk, are said", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} })); vi.spyOn(console, "error").mockImplementation(() => {});
    const seen = {}; render(<Page storage={{ saveBlob: async () => { throw new Error("no space"); } }} onClose={() => {}} seen={seen} />);
    const row = screen.getByRole("listitem", { name: "Elena Hariton" });
    fireEvent.click(within(row).getByRole("button")); expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: no space"); expect(seen.now.people[1].portrait).toBeUndefined();
    fireEvent.error(row.querySelector("img")); expect(row).toHaveTextContent("This browser cannot show it.");
  });
});
