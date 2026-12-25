import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { resolveFixture } from "./resolveHelpers.js";
import { fuzzyDate } from "../evidence/index.js";
import PersonPage from "../components/PersonPage.jsx";
import EvidencePage from "../components/evidence/EvidencePage.jsx";
import FactEvidence from "../components/evidence/FactEvidence.jsx";
import RecordRow, { usedWords } from "../components/RecordRow.jsx";
import { addLink, decideLink } from "../conclusions/personaLinks.js";
import { gedcomEvidence, supportedFacts } from "../conclusions/gedcomEvidence.js";
import { currentConclusions, writeConclusion, conclusionOf } from "../conclusions/proofNotes.js";
import { deletePerson } from "../conclusions/deletePerson.js";
import { joinCoupleEvents } from "../models/coupleFacts.js";
import { weighPerson, weighParents, markRecord, sayStance } from "../conclusions/conflicts.js";
import { attachToProject } from "../conclusions/factEvidence.js";
import { readWeighing } from "../hooks/useConflicts.js";
import { personRecordsFor } from "../conclusions/personRecords.js";
import { withholdLiving } from "../gedcomLiving.js";
import { projectPassages, personNoteTexts } from "../search/passages.js";
import { exportProjectZip, importProjectBundle } from "../share.js";
import { exportGedcom, parseGedcom, mergeGedcomImport } from "../gedcom.js";
import { ringOf } from "../conclusions/weakCitations.js";
import { createProject, normalizeProject, citationsOf } from "../models/project.js";

afterEach(() => cleanup());
const W = { timeout: 5000 };

// Ion (t3) is born in 1853 on the timeline; his baptism of 2 May 1850 says otherwise, and names Maria as his mother,
// while the tree has Ana. Dumitru's death (1890) agrees with its record.
async function setup() {
  const fx = await resolveFixture(), { library, personas, run } = fx;
  const say = async (k, property, originalValue, normalizedValue, onRecord = false) => {
    const p = personas[k], rec = await library.records.getRecord(p.recordId);
    return library.assertions.enterAsUser({ runId: run.id, subjectType: onRecord ? "record" : "persona", subjectId: onRecord ? rec.id : p.id, property, originalValue, normalizedValue, citation: { regionId: rec.regionIds[0] } });
  };
  const date = await say("b1850.child", "event.date", "2 mai 1850", fuzzyDate({ year: 1850, month: 5, day: 2, calendar: "julian" }), true);
  const death = await say("d1890.deceased", "event.date", "8 ianuarie 1890", fuzzyDate({ year: 1890, month: 1, day: 8, calendar: "julian" }), true);
  const people = fx.people.map((p) => (p.id === "t3" ? { ...p, birth: { year: 1853 } } : p)).concat({ id: "ana", name: "Ana Ene", sex: "F", birth: { year: 1826 }, death: { year: 1899 } });
  const families = fx.families.map((f) => (f.id === "f1" ? { ...f, partner2Id: "ana" } : f));
  let project = normalizeProject({ ...createProject("T"), people, families });
  for (const [k, id] of [["b1850.child", "t3"], ["d1890.deceased", "t1"]]) { const r = addLink(project, { personId: id, personaId: personas[k].id }); project = decideLink(r.project, r.link.id, "accepted", { decidedBy: "user" }).project; }
  return { ...fx, project, date, death, w: await readWeighing(library, project) };
}
let latest;
function Page({ fx, focus = null, ...rest }) {
  const [p, setP] = useState(fx.project); latest = p;
  return <PersonPage project={p} personId="t3" onChange={(fn) => setP(fn)} onOpenPerson={() => {}} onClose={() => {}} library={fx.library} records={{ list: [], waitingList: [], undated: 0 }} focus={focus} {...rest} />;
}
const birthOf = (fx, p) => weighPerson(fx.w.idx, p, "t3").find((f) => f.ref === "t3#birth");

describe("conflicts on the person page", () => {
  it("a line under the fact; compare, contradict, undo; then a conclusion, reworded and removed", async () => {
    const fx = await setup(), onOpenPage = vi.fn(); render(<Page fx={fx} onOpenPage={onOpenPage} />);
    const line = await screen.findByTestId("weigh-line", {}, W);
    expect(line).toHaveTextContent("1 record to weigh");
    fireEvent.click(screen.getByRole("button", { name: "Compare Birth" }));
    const table = screen.getByRole("table", { name: "Birth: the fact and its records" });
    expect(table).toHaveTextContent("On your timeline1853");
    const row = within(table).getByTestId("weigh-record");
    expect(row).toHaveTextContent("2 mai 1850 differs"); expect(row).toHaveTextContent("Registre Craiova"); expect(row).toHaveTextContent("Not decided");
    fireEvent.click(within(row).getByRole("button", { name: "Open the page" })); expect(onOpenPage).toHaveBeenCalledWith(expect.objectContaining({ regionId: expect.any(String) }));
    expect(latest.conflictChecks).toBeUndefined();   // looking decides nothing (I6)
    fireEvent.click(within(row).getByRole("button", { name: /^Contradicts: baptism/ }));
    expect(screen.getByTestId("weigh-standing")).toHaveTextContent("Contradicts");
    expect(screen.getByTestId("weigh-line")).toHaveTextContent("1 record contradicts it");
    expect(latest.people.find((p) => p.id === "t3").birth).toMatchObject({ year: 1853, assertionIds: [fx.date.id] });
    expect(screen.getAllByTestId("fact-ring")[0]).toHaveTextContent("No source yet");   // it does not rest on what contradicts it
    fireEvent.click(within(screen.getByTestId("weigh")).getByRole("button", { name: "Undo" }));
    expect(screen.getByTestId("weigh-line")).toHaveTextContent("1 record to weigh");
    expect(latest.people).toEqual(fx.project.people);
    fireEvent.click(screen.getByRole("button", { name: /^Not a conflict: baptism/ }));
    expect(screen.getByTestId("weigh-line")).toHaveTextContent("1 said to be no conflict");

    fireEvent.click(screen.getByRole("button", { name: "Write a conclusion on Birth" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Conclusion on Birth" }), { target: { value: "The school roll is better." } });
    fireEvent.click(screen.getByRole("button", { name: "Save conclusion" }));
    expect(screen.getByTestId("conclusion-text")).toHaveTextContent("The school roll is better.");
    fireEvent.click(screen.getByRole("button", { name: "Reword the conclusion on Birth" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Conclusion on Birth" }), { target: { value: "Two papers say 1853." } });
    fireEvent.click(screen.getByRole("button", { name: "Save conclusion" }));
    fireEvent.click(screen.getByRole("button", { name: "Earlier wordings (1)" }));
    expect(screen.getByTestId("conclusion-earlier")).toHaveTextContent("The school roll is better.");
    fireEvent.click(screen.getByRole("button", { name: "Remove the conclusion on Birth" }));
    expect(screen.queryByTestId("conclusion-text")).toBeNull();
    fireEvent.click(screen.getByText(/^Conclusion removed/).querySelector("button"));
    expect(screen.getByTestId("conclusion-text")).toHaveTextContent("Two papers say 1853.");
  });

  it("a record that names another mother: at that parent, Not a conflict and Undo; a conclusion on the tie", async () => {
    const fx = await setup(); render(<Page fx={fx} />);
    const tie = await screen.findByTestId("tie-conflict", {}, W);
    expect(tie).toHaveTextContent(/^A baptism of .* names Maria as mother\./);
    fireEvent.click(within(tie).getByRole("button", { name: "Not a conflict" }));
    expect(screen.getByTestId("tie-conflict")).toHaveTextContent("You said it is not a conflict.");
    fireEvent.click(within(screen.getByTestId("tie-conflict")).getByRole("button", { name: "Undo" }));
    expect(within(screen.getByTestId("tie-conflict")).getByRole("button", { name: "Not a conflict" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Write a conclusion on Ana Ene as mother" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Conclusion on Ana Ene as mother" }), { target: { value: "Maria was the aunt." } });
    fireEvent.click(screen.getByRole("button", { name: "Save conclusion" }));
    expect(latest.proofNotes[0].subjects).toEqual([{ kind: "parent", id: "t3>ana" }]);
  });

  it("opened from the list, the comparison is open; without the evidence layer there is none, but conclusions stay", async () => {
    const fx = await setup(); const { unmount } = render(<Page fx={fx} focus={{ compare: "t3#birth" }} />);
    expect(await screen.findByTestId("weigh", {}, W)).toBeInTheDocument(); unmount();
    render(<Page fx={{ ...fx, library: null }} />);
    expect(screen.queryByTestId("weigh-line")).toBeNull();
    expect(screen.getByRole("button", { name: "Write a conclusion on Birth" })).toBeInTheDocument();
  });
});

describe("conflicts elsewhere", () => {
  it("To review lists them, counts them and opens the comparison", async () => {
    const fx = await setup(), onOpenPerson = vi.fn();
    render(<EvidencePage storage={fx.storage} project={fx.project} onProjectChange={() => {}} initialSection="review" onOpenPerson={onOpenPerson} />);
    const list = await screen.findByTestId("conflicts-list", {}, W);
    expect(within(list).getByRole("heading")).toHaveTextContent("Conflicts to weigh (2)");
    expect(within(list).getAllByTestId("conflict-item").map((x) => x.textContent)).toEqual([expect.stringMatching(/^Ion Hariton · BirthOn your timeline: 1853Baptism.*2 mai 1850/), expect.stringMatching(/^Ion Hariton · Mother.*Maria.*Ana Ene/)]);
    expect(screen.getByLabelText("records and facts to review").title).toMatch(/2 conflicts to weigh/);
    fireEvent.click(within(list).getByRole("button", { name: "Compare Birth of Ion Hariton" }));
    expect(onOpenPerson).toHaveBeenCalledWith("t3", "t3#birth");
  });

  it("the fact editor: which way each record stands, changed there; one that contradicts offers no date", async () => {
    const fx = await setup(), onStance = vi.fn(async () => {}), onAttach = vi.fn(async () => {});
    const props = { storage: fx.storage, fact: { year: 1850, assertionIds: [fx.date.id] }, defaultQuery: "Ion", onAttach, onDetach: async () => {}, onStance, onUseDate: () => {}, detachable: [fx.date.id] };
    const { rerender } = render(<FactEvidence {...props} />);
    expect(await screen.findByTestId("evidence-stance", {}, W)).toHaveTextContent("supports");
    expect(screen.getByTestId("date-offer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Mark date .* as contradicting/ }));
    await waitFor(() => expect(onStance).toHaveBeenCalledWith(fx.date.id, "contradicts"));
    rerender(<FactEvidence {...props} contradicting={[fx.date.id]} />);
    expect(screen.getByTestId("evidence-stance")).toHaveTextContent("contradicts");
    expect(screen.queryByTestId("date-offer")).toBeNull();
    cleanup(); render(<FactEvidence {...props} fact={{ year: 1853 }} detachable={[]} defaultQuery="Dumitru" />);
    fireEvent.click(await screen.findByRole("button", { name: "Attach evidence…" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Attach as contradicting date 8 ianuarie/ }, W));
    await waitFor(() => expect(onAttach).toHaveBeenCalledWith(fx.death.id, "contradicts"));
  });

  it("said in the editor, it is settled, and comes back when the fact changes", async () => {
    const fx = await setup(), t = { personId: "t3", kind: "birth", assertionId: fx.date.id };
    const p = sayStance(fx.w.idx, attachToProject(fx.project, { ...t, stance: "contradicts" }), { ...t, stance: "contradicts" });
    expect(birthOf(fx, p)).toMatchObject({ open: 0, rows: [{ state: "settled", stance: "contradicts" }] });
    expect(birthOf(fx, { ...p, people: p.people.map((x) => (x.id === "t3" ? { ...x, birth: { ...x.birth, year: 1850 } } : x)) }).open).toBe(1);
    const q = sayStance(fx.w.idx, p, { ...t, stance: "supports" });
    expect(birthOf(fx, q).rows[0]).toMatchObject({ state: "settled", stance: "supports" });
  });

  it("the person's records say contradicts, not evidence for", async () => {
    const fx = await setup(), f = birthOf(fx, fx.project), p = markRecord(fx.project, f, f.rows[0], "contradicts").project;
    const r = personRecordsFor(await fx.library.searchIndex.snapshot(), p, ["t3"]).t3.list[0];
    expect(usedWords(r)).toBe("contradicts: Birth");
    expect(usedWords({ used: ["Birth", "Death"], contradicts: ["Death"] })).toBe("evidence for: Birth · contradicts: Death");
    expect(usedWords({ used: [] })).toBe("not used yet");
    render(<RecordRow r={r} />); expect(screen.getByTestId("records-used")).toHaveTextContent("contradicts: Birth");
  });
});

describe("conclusions and marks travel, and go with a person", () => {
  const concluded = async () => {
    const fx = await setup(), f = birthOf(fx, fx.project); let p = markRecord(fx.project, f, f.rows[0], "contradicts").project;
    const [tie] = weighParents(fx.w.idx, p, "t3");
    p = { ...p, conflictChecks: [...p.conflictChecks, { conclusion: tie.ref, recordId: tie.recordId, decision: "none", print: tie.print }] };
    for (const [s, text] of [[{ kind: "fact", id: "t3#birth" }, "Two papers say 1853."], [{ kind: "parent", id: "t3>ana" }, "Maria was the aunt."], [{ kind: "family", id: "f2" }, "Married in church."]]) p = writeConclusion(p, s, text);
    return { fx, p };
  };
  it("Search finds them on a birth and on a tie, only as they stand; Matches reads those of the person's facts", async () => {
    const { p } = await concluded(), q = writeConclusion(p, { kind: "fact", id: "t3#birth" }, "Three papers say 1853.");
    expect(projectPassages(q).filter((x) => x.noteKind === "proof").map((x) => [x.label, x.text, x.open])).toEqual([
      ["Conclusion · Ana Ene as parent of Ion Hariton", "Maria was the aunt.", { kind: "person", personId: "t3" }],
      ["Conclusion · Ion Hariton and Elena Hariton (b. Băltăceanu)", "Married in church.", { kind: "person", personId: "t3" }],
      ["Conclusion · Ion Hariton", "Three papers say 1853.", { kind: "person", personId: "t3", ref: "t3#birth" }]]);
    expect(personNoteTexts(q, "t3")).toEqual(["Three papers say 1853."]);
  });
  it("deleting a parent takes the conclusion on that tie, deleting the child all of theirs", async () => {
    const { p } = await concluded();
    const a = deletePerson(p, "ana", { decidedBy: "user" }).project;
    expect(a.proofNotes.map((n) => n.text)).toEqual(["Two papers say 1853.", "Married in church."]);
    expect(a.conflictChecks).toHaveLength(1);
    const b = deletePerson(p, "t3", { decidedBy: "user" }).project;
    expect([b.proofNotes, b.conflictChecks]).toEqual([[], []]);
  });
  it("events joined into the couple's marriage keep their conclusion and marks", async () => {
    const { p } = await concluded();
    let q = { ...p, people: p.people.map((x) => (x.id === "t3" ? { ...x, events: [{ id: "e", type: "marriage", label: "Marries Elena Hariton", year: 1875, assertionIds: [] }] } : x)) };
    q = writeConclusion({ ...q, conflictChecks: [{ conclusion: { kind: "fact", id: "t3#event:e" }, recordId: "r", decision: "none", print: "" }] }, { kind: "fact", id: "t3#event:e" }, "By the register.");
    const j = joinCoupleEvents(q, { familyId: "f2" });
    expect(conclusionOf(j, { kind: "fact", id: "f2#marriage" }).current.text).toBe("By the register.");
    expect(j.conflictChecks[0].conclusion.id).toBe("f2#marriage");
  });
  it("a bundle brings everything back; an older project opens unchanged", async () => {
    const { fx, p } = await concluded(), { project: back } = await importProjectBundle(await exportProjectZip(p, fx.storage), fx.storage);
    for (const k of ["proofNotes", "conflictChecks", "conclusionEvidence"]) expect(back[k]).toEqual(p[k]);
    expect(birthOf(fx, back).open).toBe(0);
    expect(normalizeProject(fx.project)).toBe(fx.project);
  });

  it.each(["5.5.1", "7.0"])("GEDCOM %s: the conclusion as a note, the record cited as contradicting, and read back so", async (version) => {
    const { fx, p } = await concluded(), evidence = await gedcomEvidence(fx.library, p);
    expect(supportedFacts(evidence)).toBe(0);
    const out = (q, more = {}) => exportGedcom(q.people, { families: q.families, version, evidence, conclusions: currentConclusions(q), ...more });
    expect(out(p)).not.toMatch(/1 BIRT\n2 DATE 1853/);   // a record that contradicts it does not prove it
    const v = { ...p, people: p.people.map((x) => (x.id === "t3" ? { ...x, birth: { ...x.birth, verified: true } } : x)) }, ged = out(v);
    expect(ged).toMatch(/1 BIRT\n2 DATE 1853\n2 NOTE Conclusion: Two papers say 1853\.\n2 SOUR @S1@\n(3 .*\n|4 .*\n)*3 NOTE Contradicts this fact/);
    expect(ged).toContain("1 NOTE Conclusion on Ana Ene as mother of Ion Hariton: Maria was the aunt.");
    expect(ged).toMatch(/1 NOTE Conclusion on Ion Hariton and Elena Hariton .*: Married in church\./);
    const read = parseGedcom(ged), ion = read.people.find((x) => x.birth.year === 1853), { birth } = ion, back = mergeGedcomImport(createProject("Back"), read), said = currentConclusions(back.project);
    expect(birth.note).toBeUndefined();
    expect(said.get(`fact|${ion.id}#birth`)).toBe("Two papers say 1853.");   // a conclusion again (PR #63 review, a)
    expect([...said.values()].sort()).toEqual(["Maria was the aunt.", "Married in church.", "Two papers say 1853."]);
    expect(birth.sourceId).toBeNull(); expect(citationsOf(birth)).toEqual([expect.objectContaining({ contradicts: true })]);
    expect(ringOf(birth)).toBe("none");
    // a living mother: nothing said about her
    const w = withholdLiving({ people: v.people, families: v.families, evidence }, ["ana"], "living");
    const kept = exportGedcom(w.people, { ...w, version, conclusions: currentConclusions(v) });
    expect(kept).not.toMatch(/Ana Ene|aunt/); expect(kept).toContain("Married in church.");
    expect(exportGedcom(w.people, { ...withholdLiving({ people: v.people, families: v.families, evidence }, ["t3"], "omit"), version, conclusions: currentConclusions(v) })).not.toMatch(/Married in church/);
  });
});
