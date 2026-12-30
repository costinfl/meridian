import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { researchTask, livingAround, namesLeft, readTaskContext, relatives } from "../researchTask.js";
import { createProject } from "../models/project.js";
import { derivePeopleFromFamilies } from "../models/families.js";
import { saveQuestion, saveSearch, saveTask, tasksOf, researchOf, researchWithout } from "../conclusions/researchLog.js";
import { validateExtraction, createEvidenceLibrary, readAnswer, askAgain } from "../evidence/index.js";
import { EXAMPLE_ANSWER, FINDINGS_SCHEMA } from "../evidence/contract/findings.js";
import { applyAnswer, saveFindings, savedFindings, undoAnswer, isFindingCopy, AGENT_LINK_METHOD } from "../conclusions/findingRecords.js";
import { waitingMatches, acceptMatch, AGENT_METHOD } from "../conclusions/matching.js";
import { currentLinks } from "../conclusions/personaLinks.js";
import { gedcomEvidence } from "../conclusions/gedcomEvidence.js";
import { sourceRows } from "../conclusions/sourceList.js";
import ResearchPart from "../components/person/ResearchPart.jsx";
import { range } from "../components/evidence/MatchesSection.jsx";
import { withdrawRecord } from "../conclusions/recordWithdrawal.js";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import { exportProjectZip, importProjectBundle } from "../share.js";
import ReviewSection from "../components/evidence/ReviewSection.jsx";
import { freshStorage } from "./evidenceHelpers.js";

afterEach(() => cleanup());

const V = { verified: true };
const P = (id, name, more = {}) => ({ id, name, sex: "M", spouseIds: [], birth: {}, death: {}, events: [], periods: [], groups: [], media: [], ...more });
const kid = (personId) => ({ personId, pedigree: "birth" });
/** Stoian + Ana → Ion, Gheorghe; Ion + Maria → Toma; Toma + Livia (living) → Luca (living). */
function family() {
  const families = [
    { id: "f0", partner1Id: "s", partner2Id: "a", children: [kid("i"), kid("g")] },
    { id: "f1", partner1Id: "i", partner2Id: "m", marriage: { year: 1870 }, children: [kid("t")] },
    { id: "f3", partner1Id: "t", partner2Id: "l", marriage: { year: 1999, place: "Secretville", ...V }, children: [kid("u")] },
  ];
  const people = derivePeopleFromFamilies([
    P("i", "Ion Hariton", { birth: { year: 1850, place: "Săhăteni", ...V }, death: {}, events: [{ id: "e1", label: "Buys land", type: "note", year: 1880, place: "Săhăteni", note: "By lot." }], periods: [{ id: "p1", label: "Teacher", start: 1875, end: 1890 }] }),
    P("s", "Stoian Hariton", { birth: { year: 1820, place: "Buzău", ...V } }), P("a", "Ana Hariton", { sex: "F" }), P("m", "Maria Hariton", { sex: "F" }), P("g", "Gheorghe Hariton", { birth: { year: 1853 } }),
    P("t", "Toma Hariton", { birth: { year: 1875 }, death: { year: 1950 } }),
    P("l", "Livia Secret", { sex: "F", living: "yes", birth: { year: 1970, place: "Secretville", note: "hidden words" } }), P("u", "Luca Secret", { living: "yes", birth: { year: 2001, ...V } }),
  ], families);
  return { ...createProject("Private name"), people, families, sources: [] };
}
const task = (project, o = {}, evidence = null) => researchTask(project, evidence, { personId: "i", taskId: "T-1", day: "2026-12-30", ...o });
const ids = (r) => r.all.map((g) => g.id);

describe("a research task: what to look for", () => {
  it("each gap, and none for what is known", () => {
    const p = family(), t = task(p);
    expect(ids(t)).toEqual(["birth", "death", "marriage:f1", "sources", "places", "work", "press"]);
    expect(t.all[0].text).toBe("The exact date of Ion Hariton's birth. Known so far: 1850; Săhăteni.");
    expect(t.all[1].text).toBe("When and where did Ion Hariton die?");
    expect(t.all[2].text).toContain("marry Maria Hariton");
    const full = { ...p, people: p.people.map((x) => (x.id === "i" ? { ...x, birth: { year: 1850, month: 3, day: 2, place: "X", ...V }, death: { year: 1920, month: 1, day: 1, place: "Y", ...V }, events: [], periods: [] } : x)), families: p.families.map((f) => (f.id === "f1" ? { ...f, marriage: { year: 1870, place: "X", ...V } } : f)) };
    expect(task(full).all.filter((g) => g.group === "gaps")).toEqual([]);
    expect(ids(task(p, { personId: "s" }))).toContain("parents");
  });
  it("weak facts, and conflicts with what the record says", () => {
    const p = family(); p.sources = [{ id: "s1", title: "A letter", type: "text" }];
    p.people = p.people.map((x) => (x.id === "i" ? { ...x, events: [{ ...x.events[0], citations: [{ sourceId: "s1", quality: 1 }] }] } : x));
    const conflicts = [{ personId: "i", facts: [{ ref: "i#birth", rows: [{ state: "open", recordId: "R", kind: "death", conflict: true, claims: [{ conflict: true, kind: "date", text: "1848" }] }] }], parents: [] }];
    const ev = { sources: [], factCitations: {}, linkedRecords: {}, images: [] };
    const t = task(p, { conflicts }, ev);
    expect(t.all.find((g) => g.id === "weak").text).toContain("Buys land 1880, Săhăteni");
    expect(t.all.find((g) => g.id === "conflict:i#birth").text).toBe("Which is right? The tree has Birth 1850, Săhăteni, but a death record says 1848.");
  });
  it("open questions and places still to look, with your own words; only what is ticked is in the text", () => {
    let p = saveQuestion(family(), { id: "q1", text: "Was he a soldier in 1877?", personIds: ["i"] });
    p = saveSearch(p, { id: "x1", where: "Archives Buzău", result: "todo", lookedFor: "land papers", yearFrom: 1878, yearTo: 1882, personIds: ["i"], questionId: "q1" });
    p = saveSearch(p, { id: "x2", where: "FamilySearch", result: "nothing", lookedFor: "his baptism", personIds: ["i"] });
    const t = task(p, { chosen: ["question:q1", "look:x1"], own: "Did he write letters?\n\n Who taught him?" });
    expect(t.goals).toEqual([{ key: "G1", text: "Was he a soldier in 1877?", questionId: "q1" }, { key: "G2", text: "Look in Archives Buzău, 1878–1882; for: land papers.", questionId: "q1" }, { key: "G3", text: "Did he write letters?", questionId: null }, { key: "G4", text: "Who taught him?", questionId: null }]);
    expect(t.text).toContain("- **G4** Who taught him?");
    expect(t.text).not.toContain("When and where did Ion Hariton die?");
    expect(t.text).toContain("- FamilySearch, for his baptism: nothing found");
  });
});

describe("a research task: living people", () => {
  it("nobody living is in the text unless ticked, in no part of it", () => {
    let p = saveQuestion(family(), { id: "q1", text: "What did Livia Secret say of him?", personIds: ["t", "l"] });
    const t = task(p, { personId: "t" });
    for (const w of ["Livia", "Luca", "Secret", "1970", "2001", "1999", "hidden words"]) expect(t.text).not.toContain(w);
    expect(t.text).toContain("- partner: a living person, not named here");
    expect(t.text).toContain("- child: a living person, not named here");
    expect(t.leftOut).toBe(1);
    const some = task(p, { personId: "t", named: ["l"] });
    expect(some.text).toContain("partner: **Livia Secret**");
    expect(some.text).not.toContain("Luca");
    expect(some.text).toContain("What did Livia Secret say of him?");
  });
  it("a task about a living person only when they are ticked themselves", () => {
    const p = family();
    expect(task(p, { personId: "l" })).toMatchObject({ withheld: true, text: "", goals: [] });
    const t = task(p, { personId: "l", named: ["l"] });
    expect(t.text).toContain("# Research task: Livia Secret");
    expect(t.text).not.toContain("Luca");
    expect(ids(t)).not.toContain("death");
    expect(livingAround(p, "t").map((x) => [x.id, x.relation])).toEqual([["l", "partner"], ["u", "child"]]);
    expect(livingAround(p, "l").map((x) => x.id)).toEqual(["l", "u"]);
  });
  it("points out a full name left in something typed", () => {
    const p = family(); p.people = p.people.map((x) => (x.id === "t" ? { ...x, events: [{ id: "n", label: "Story", type: "note", year: 1940, note: "Told by LIVIA  Secret." }] } : x));
    const t = task(p, { personId: "t" });
    expect(namesLeft(p, t.text)).toEqual([{ id: "l", name: "Livia Secret" }]);
    expect(namesLeft(p, t.text, ["l"])).toEqual([]);
    expect(namesLeft(p, "the Secret of Livia")).toEqual([]);
  });
});

describe("a research task: the text", () => {
  it("is the same for the same project, says who is who, and gives the format; not the project's name", () => {
    const p = family(), t = task(p);
    expect(task(p).text).toBe(t.text);
    expect(relatives(p, "i").map((r) => [r.id, r.relation])).toEqual([["s", "father"], ["a", "mother"], ["m", "partner"], ["t", "child"], ["g", "sibling"]]);
    expect(t.text).toContain("- father: **Stoian Hariton**, born 1820 in Buzău");
    expect(t.text).toContain("- 1880: Buys land, Săhăteni (not verified)\n  - Note: By lot.");
    expect(t.text).toContain("Task number: `T-1`");
    expect(t.text).not.toContain("Private name");
    expect(t.text).not.toMatch(/undefined|null,|NaN|\[object/);
    const blocks = [...t.text.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
    expect(blocks[1]).toEqual(FINDINGS_SCHEMA);
    expect(readAnswer(JSON.stringify(blocks[0]))).toMatchObject({ ok: true, errors: [], answer: { taskId: "T-1" } });
  });
  it("names the place as it was in the year of the fact, and who else old records name", async () => {
    const library = createEvidenceLibrary(freshStorage()), put = async (kind, name) => { const x = await library.places.createPlace({ kind }); await library.places.addName({ placeId: x.id, name, language: "ro" }); return x.id; };
    const [v, a, b] = [await put("settlement", "Săhăteni"), await put("county", "Județul Saac"), await put("county", "Județul Buzău")];
    await library.places.addParent({ childId: v, parentId: a, validFrom: "1800-01-01", validTo: "1860-12-31" });
    await library.places.addParent({ childId: v, parentId: b, validFrom: "1861-01-01" });
    const p = { ...family(), settings: { placeLinks: { sahateni: v } } };
    const [saved] = await saveFindings({ library, storage: { saveBlob: async () => {} }, findings: [{ ...EXAMPLE_ANSWER.findings[0], at: 0 }] });
    let q = applyAnswer(p, { task: { id: "T", personId: "i", goals: [] }, saved: [saved] }).project;
    q = acceptMatch(q, currentLinks(q)[0].id, { decidedBy: "me" }).project;
    const evidence = await gedcomEvidence(library, q), t = task(q, await readTaskContext({ library, project: q, personId: "i", evidence }), evidence);
    expect(t.text).toContain("Săhăteni [then: Săhăteni, Județul Saac]");
    expect(t.text).toContain("Săhăteni [then: Săhăteni, Județul Buzău]");
    expect(t.text).toContain("Also in it: Vasile Exemplu (father, plugar); Maria (mother)");
    expect(t.text).toContain("Also written: Ion.");
  });
  it("tasks are kept with the project and go with their person", () => {
    let p = saveTask(family(), { id: "T-1", personId: "i", goals: [], createdAt: "2026-12-30" });
    p = saveTask(p, { id: "T-1", personId: "i", goals: [{ key: "G1", text: "x", questionId: null }], createdAt: "2026-12-30" });
    expect(tasksOf(p)).toHaveLength(1);
    expect(tasksOf(saveQuestion(p, { text: "Why?", personIds: ["i"] }))).toHaveLength(1);
    expect(tasksOf(researchWithout(p, "i"))).toEqual([]);
    expect(tasksOf(family())).toEqual([]);
  });
});

const answer = (over = {}) => ({ ...structuredClone(EXAMPLE_ANSWER), taskId: "T-1", ...over });
describe("an agent's answer: reading it", () => {
  it("as JSON, in a code block, or with words around it", () => {
    const j = JSON.stringify(answer());
    for (const s of [j, `\uFEFF${j}`, `Here it is:\n\`\`\`json\n${j}\n\`\`\`\nDone.`, `I found this. ${j} Good luck!`]) expect(readAnswer(s)).toMatchObject({ ok: true, errors: [], answer: { findings: [{ at: 0 }], searches: [{ at: 0 }] } });
  });
  it("what cannot be read is said in words", () => {
    expect(readAnswer("  ").errors).toEqual(["There is nothing in it."]);
    expect(readAnswer('{"format": "meridian-find').errors[0]).toMatch(/No JSON was found/);
    expect(readAnswer("x".repeat(5e6 + 1)).errors[0]).toMatch(/too long/);
    expect(readAnswer('{"format":"other","searches":[],"findings":{},"extra":1}').errors).toEqual(expect.arrayContaining(["“taskId” is missing", "“extra” is not part of the format", 'format: must be "meridian-findings-1"', "findings: must be a list"]));
  });
  it("a bad entry is set aside, the others stay", () => {
    const good = answer().findings[0], bad = (f) => ({ ...structuredClone(good), ...f });
    const r = readAnswer(JSON.stringify(answer({ findings: [
      bad({ source: { title: "T", url: "javascript:alert(1)" } }), bad({ subject: "p9" }), bad({ quote: undefined }), good,
      bad({ record: { ...good.record, eventDate: { asWritten: "30 feb", year: 1871, month: 2, day: 30 } } }), bad({ record: { ...good.record, box: { x0: 0, y0: 0, x1: 1, y1: 1 } } }), bad({ settings: { key: 1 } }), bad({ record: { ...good.record, personas: [] } }),
    ], searches: [{ where: "A", lookedFor: "b", result: "maybe" }, { where: "A", lookedFor: "b", result: "nothing", yearFrom: 1900, yearTo: 1800 }] })));
    expect(r.ok).toBe(true);
    expect(r.answer.findings.map((f) => f.at)).toEqual([3]);
    expect(r.answer.searches).toEqual([]);
    expect(r.errors).toEqual(expect.arrayContaining(["Finding 1, source, url: is not a web address (http or https)", "Finding 2: nobody in the record has the key “p9” given as its subject", "Finding 3: “quote” is missing",
      "Finding 6, record: “box” is not part of the format", "Finding 7: “settings” is not part of the format", "Search 1, result: must be one of: found, nothing, unclear", "Search 2: the last year is before the first one"]));
    expect(r.errors.some((e) => /^Finding 5, record, eventDate/.test(e))).toBe(true);
    expect(askAgain(r.errors, "T-1")).toContain("- Finding 3: “quote” is missing");
  });
  it("its record is one of the extraction contract", () => {
    expect(validateExtraction({ schemaVersion: "1", records: [EXAMPLE_ANSWER.findings[0].record] }).ok).toBe(true);
  });
});

describe("an agent's answer: keeping it", () => {
  let library, storage;
  beforeEach(() => { storage = freshStorage(); library = createEvidenceLibrary(storage); });
  const T = { id: "T-1", personId: "i", goals: [{ key: "G1", text: "x", questionId: "q1" }], createdAt: "2026-12-30T10:00:00Z" };
  const start = () => saveTask(saveQuestion(family(), { id: "q1", text: "When was he born?", personIds: ["i"] }), T);

  it("findings become proposed records with their source and text; nothing changes on the person", async () => {
    const p = start(), a = readAnswer(JSON.stringify(answer())).answer;
    const saved = await saveFindings({ library, storage, findings: a.findings, taskId: "T-1" });
    const r = applyAnswer(p, { task: T, saved, background: a.background, searches: a.searches, at: "2026-12-30T12:00:00.000Z" });
    expect(r.project.people).toEqual(p.people);
    const rows = (await library.searchIndex.snapshot()).assertions;
    expect(rows.length).toBeGreaterThan(8);
    expect(rows.every((x) => x.status === "proposed" && x.agent === "import" && x.citation.regionId)).toBe(true);
    const [copy] = await library.copies.listCurrent(), source = await library.sources.get(copy.sourceId);
    expect(isFindingCopy(copy)).toBe(true);
    expect(source).toMatchObject({ kind: "civil-register", url: EXAMPLE_ANSWER.findings[0].source.url });
    expect((await library.textLayers.current(saved[0].regionId))?.originalText ?? "").toContain("Quoted:\nIon, fiul lui Vasile Exemplu");
    // the link waits in Matches; it is not accepted
    expect(AGENT_METHOD).toBe(AGENT_LINK_METHOD);
    expect(waitingMatches(currentLinks(r.project))).toMatchObject([{ personId: "i", personaId: saved[0].personaId, status: "candidate", rationale: expect.stringContaining("Same village") }]);
    // the search is under its question, which stays open
    expect(researchOf(r.project).searches).toMatchObject([{ questionId: "q1", personIds: ["i"], result: "found", lookedAt: "2026-12-30", origin: "research-agent" }]);
    expect(researchOf(r.project).questions[0].status).toBe("open");
    expect(r.project.contextEvents).toMatchObject([{ lane: "local", label: "Cholera in the county", year: 1873, end: null }]);
    expect(tasksOf(r.project)[0].readAt).toBe("2026-12-30T12:00:00.000Z");
    expect(sourceRows(r.project, await library.searchIndex.snapshot())[0]).toMatchObject({ findings: 1, indexEntries: 0, files: [] });
    // Undo takes back the background and the search only
    const u = undoAnswer(r.project, r);
    expect([u.contextEvents, researchOf(u).searches, tasksOf(u).length, currentLinks(u).length]).toEqual([[], [], 1, 1]);
  });
  it("read again, or found again by another task, nothing is there twice", async () => {
    const a = readAnswer(JSON.stringify(answer())).answer, keep = async (p, task, f) => { const saved = await saveFindings({ library, storage, findings: f }); return { saved, ...applyAnswer(p, { task, saved, background: a.background, searches: a.searches }) }; };
    const one = await keep(start(), T, a.findings), before = (await library.searchIndex.snapshot()).assertions.length;
    const again = structuredClone(a.findings); again[0].why = "Other words"; again[0].quote = again[0].quote.replace(", plugar", ",  plugar");
    const two = await keep(one.project, { ...T, id: "T-2" }, again);
    expect(two.saved[0]).toMatchObject({ already: true, personaId: one.saved[0].personaId });
    expect([two.linked, two.events, two.searches]).toEqual([0, [], []]);
    expect((await library.searchIndex.snapshot()).assertions).toHaveLength(before);
    expect((await savedFindings(library, again)).size).toBe(1);
    // two findings of one page share its source
    const other = structuredClone(a.findings); other[0].quote = "Another line"; await saveFindings({ library, storage, findings: other });
    expect(await library.sources.list()).toHaveLength(1);
  });
  it("a withdrawn finding is found again in Documents, to restore; and findings travel in a bundle", async () => {
    const blobs = new Map(), store = (ad) => new Proxy(ad, { get: (o, k) => (k === "saveBlob" ? async (n, b) => { blobs.set(n, b); } : k === "loadBlob" ? async (n) => blobs.get(n) ?? null : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    const from = store(storage), a = readAnswer(JSON.stringify(answer())).answer;
    const saved = await saveFindings({ library, storage: from, findings: a.findings }), p = applyAnswer(start(), { task: T, saved, searches: a.searches }).project;
    const zip = await exportProjectZip(p, from);
    await withdrawRecord({ library, project: p, recordId: saved[0].recordId, reason: "not him" });
    render(<DocumentsSection storage={from} library={library} project={p} onProjectChange={() => {}} />);
    const list = await screen.findByTestId("findings-note");
    expect(list).toHaveTextContent("Found by research agents (1)"); expect(list).toHaveTextContent("Registrul stării civile, născuți, comuna Exemplu, 1871 · page 45 · withdrawn");
    fireEvent.click(within(list).getByText("Open"));
    await waitFor(() => expect(screen.getByTestId("finding-words")).toHaveTextContent("Ion, fiul lui Vasile Exemplu"));
    blobs.clear();
    const there = freshStorage(); await there._open(); const to = store(there), got = await importProjectBundle(zip, to), lib = createEvidenceLibrary(to);
    expect(tasksOf(got.project ?? got)).toHaveLength(1);
    const [c] = await lib.copies.listCurrent(); expect(isFindingCopy(c)).toBe(true); expect(blobs.size).toBe(1);
    expect((await savedFindings(lib, a.findings)).size).toBe(1);
  });
  it("applied to a newer project it gives the same ids; a person who is gone is refused", () => {
    const a = readAnswer(JSON.stringify(answer())).answer, o = { task: T, background: a.background, searches: a.searches, ids: ["e1", "s1"], at: "2026-12-30T12:00:00.000Z" };
    expect(applyAnswer(start(), o)).toMatchObject({ events: ["e1"], searches: ["s1"] });
    expect(() => applyAnswer({ ...start(), people: [] }, o)).toThrow(/no longer in the project/);
  });
});

describe("the two windows", () => {
  function Page({ start, storage, library, id = "i", ...agent }) {
    const [p, set] = React.useState(start); Page.now = p;
    return <ResearchPart project={p} personId={id} onChange={set} agent={{ library, storage, loadEvidence: null, loadConflicts: null, onDownload: vi.fn(), onReview: vi.fn(), ...agent }} />;
  }
  it("the task: ticks change the text, the living are asked about, and copying notes it", async () => {
    const written = vi.fn(async () => {}); Object.defineProperty(navigator, "clipboard", { value: { writeText: written }, configurable: true });
    render(<Page start={family()} id="t" />);
    fireEvent.click(screen.getByText("Research task for an agent…"));
    const box = await screen.findByLabelText(/The whole text/);
    expect(box.value).not.toContain("Livia");
    fireEvent.click(within(screen.getByTestId("task-living")).getByLabelText(/Livia Secret, partner/));
    expect(box.value).toContain("Livia Secret");
    const goal = within(screen.getByTestId("task-gaps")).getAllByRole("checkbox")[0], words = goal.closest("label").textContent;
    expect(box.value).toContain(words); fireEvent.click(goal); expect(box.value).not.toContain(words);
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: "Did he sing?" } });
    expect(box.value).toContain("Did he sing?");
    expect(tasksOf(Page.now)).toEqual([]);
    fireEvent.click(screen.getByText("Copy the task"));
    await screen.findByText(/^Copied\./);
    expect(written).toHaveBeenCalledWith(box.value);
    expect(tasksOf(Page.now)).toMatchObject([{ personId: "t", readAt: null }]);
    await new Promise((r) => setTimeout(r, 30)); expect(screen.getByTestId("task-says")).toHaveTextContent("Copied.");   // it stays
    expect(box.value).toContain(tasksOf(Page.now)[0].id);
  });
  it("a living person: ticked first", async () => {
    render(<Page start={family()} id="l" />);
    fireEvent.click(screen.getByText("Research task for an agent…"));
    await screen.findByText(/Livia Secret counts as living/);
    expect(screen.queryByText("Copy the task")).toBeNull();
    fireEvent.click(screen.getByLabelText(/Livia Secret, the person of this task/));
    expect(await screen.findByText("Copy the task")).toBeInTheDocument();
  });
  it("the answer: checked, chosen, kept, undone, and shown in To review as the agent's words", async () => {
    const storage = freshStorage(), library = createEvidenceLibrary(storage), onReview = vi.fn();
    render(<Page start={saveTask(family(), { id: "T-1", personId: "i", goals: [], createdAt: "2026-12-30T10:00:00Z" })} storage={storage} library={library} onReview={onReview} />);
    fireEvent.click(screen.getByText("Read the agent's answer…"));
    const paste = async (v) => { fireEvent.change(await screen.findByLabelText("The agent's answer"), { target: { value: v } }); fireEvent.click(screen.getByText("Read it")); };
    await paste("no");
    expect(await screen.findByTestId("answer-errors")).toHaveTextContent("No JSON was found");
    await paste(JSON.stringify(answer({ taskId: "elsewhere" })));
    expect(await screen.findByTestId("answer-stranger")).toHaveTextContent("Nothing was kept");
    fireEvent.click(screen.getByText("Choose another"));
    await paste(JSON.stringify(answer()));
    const found = await screen.findByTestId("answer-findings");
    expect(found).toHaveTextContent("Quoted by the agent, not checked"); expect(found).toHaveTextContent("Against: The tree has 1870");
    fireEvent.click(screen.getByLabelText("Keep background 1"));
    fireEvent.click(await screen.findByText("Keep 2 entries"));
    expect(await screen.findByTestId("answer-done")).toHaveTextContent("Kept: 1 record, 0 context events, 1 search.");
    expect(researchOf(Page.now).searches).toHaveLength(1);
    fireEvent.click(screen.getByText("Undo the background and searches"));
    expect(researchOf(Page.now).searches).toHaveLength(0);
    fireEvent.click(screen.getByText("Go to To review")); expect(onReview).toHaveBeenCalled();
    cleanup();
    render(<ReviewSection library={library} project={Page.now} onProjectChange={() => {}} onOpen={() => {}} />);
    const card = await screen.findByTestId("review-card");
    expect(card).toHaveTextContent("Found by a research agent");
    expect(within(card).getByText("Look at the source")).toHaveAttribute("href", EXAMPLE_ANSWER.findings[0].source.url);
  });
  it("without the evidence library the records cannot be kept, the rest can", async () => {
    render(<Page start={saveTask(family(), { id: "T-1", personId: "i", goals: [], createdAt: "2026-12-30T10:00:00Z" })} library={null} />);
    fireEvent.click(screen.getByText("Read the agent's answer…"));
    fireEvent.change(await screen.findByLabelText("The agent's answer"), { target: { value: JSON.stringify(answer()) } }); fireEvent.click(screen.getByText("Read it"));
    expect(await screen.findByTestId("answer-findings")).toHaveTextContent("so they cannot be kept");
    fireEvent.click(screen.getByText("Keep 2 entries"));
    await waitFor(() => expect(Page.now.contextEvents).toHaveLength(1));
  });
});

describe("small things the trial showed", () => {
  it("a range of days is said in the year it lies in", () => {
    const d = (y, m, x) => Math.floor(Date.UTC(y, m - 1, x) / 864e5) + 2440588;
    expect(range([d(1836, 12, 11), d(1836, 12, 11)])).toBe("1836");
    expect(range([d(1850, 1, 1), d(1850, 12, 31)])).toBe("1850");
    expect(range([d(1850, 1, 13), d(1851, 1, 12)])).toBe("1850");   // a year of the old calendar
    expect(range([d(1840, 1, 1), d(1842, 12, 31)])).toBe("1840–1842");
  });
});
