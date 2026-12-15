import { describe, it, expect } from "vitest";
import { notePage, by } from "./notesHelpers.js";
import { fuzzyDate, linkNote } from "../evidence/index.js";
import { createProject, normalizeProject } from "../models/project.js";
import { addLink, decideLink } from "../conclusions/personaLinks.js";
import { noteFactOffers, addNoteFact, skipNoteFact } from "../conclusions/noteFacts.js";

/** The stamp of notePage read by the AI (date and place proposed), its person accepted for tree person t1. */
async function setup({ person = {}, kind, parts = {} } = {}) {
  const fx = await notePage();
  const { library, N, A } = fx;
  if (kind) { /* a death stamp instead of the marriage */
    const run = await library.runs.startRun({ processor: "manual" });
    const rec = await library.records.createRecord({ kind, regionIds: N.record.regionIds, runId: run.id, event: fuzzyDate({ year: 1890 }), personas: [{ nameAsWritten: "Ioan Popa", role: "deceased", sex: "male" }] });
    fx.N = rec;
  }
  const llm = await library.runs.startRun({ processor: "llm-extraction" });
  const regionId = fx.N.record.regionIds[0];
  const year = kind ? 1890 : 1872;
  const date = await library.assertions.propose({ subjectType: "record", subjectId: fx.N.record.id, property: "event.date", originalValue: `${year}`, normalizedValue: fuzzyDate({ year, ...parts }), runId: llm.id, citation: { regionId } });
  const place = await library.assertions.propose({ subjectType: "record", subjectId: fx.N.record.id, property: "event.place", originalValue: "Ploiești", runId: llm.id, citation: { regionId } });
  await linkNote({ library, noteRecordId: fx.N.record.id, entryRecordId: A.record.id, notePersonaId: fx.N.personas[0].id, entryPersonaId: by(A, "Ion Popa").id });
  let project = normalizeProject({ ...createProject("T"), people: [{ id: "t1", name: "Ion Popa", sex: "M", birth: { year: 1850 }, events: [], periods: [], groups: [], ...person }] });
  const l = addLink(project, { personId: "t1", personaId: fx.N.personas[0].id });
  project = decideLink(l.project, l.link.id, "accepted", { decidedBy: "user" }).project;
  return { ...fx, project, date, place };
}

describe("a note's event on the timeline (PR #20 review, a)", () => {
  it("a marriage stamp is offered as a new event; Confirm and add confirms its date and place and attaches them", async () => {
    const { library, project, date, place, N } = await setup();
    const [offer, ...rest] = await noteFactOffers({ library, project });
    expect(rest).toEqual([]);
    expect(offer).toMatchObject({ action: "new-event", kind: "marriage", year: 1872, place: "Ploiești", label: "Marriage (stamp on the baptism of 1850)", needsConfirm: true, personId: "t1" });
    const next = await addNoteFact({ library, project, offer });
    const ev = next.people[0].events.find((e) => e.fromRecordId === N.record.id);
    expect(ev).toMatchObject({ year: 1872, type: "marriage", label: "Marriage (stamp on the baptism of 1850)", place: "Ploiești" });
    expect(ev.assertionIds).toEqual([date.id, place.id]);
    expect((await library.assertions.get(date.id)).status).toBe("confirmed");
    expect(next.conclusionEvidence.filter((c) => c.conclusion.id.startsWith("t1#event:"))).toHaveLength(2);
    expect(await noteFactOffers({ library, project: next })).toEqual([]);               // never twice
    expect(await noteFactOffers({ library, project: normalizeProject(next) })).toEqual([]); // fromRecordId survives
  });

  it("a stamp with a day and month keeps them, in its calendar, on the new event", async () => {
    const { library, project, N } = await setup({ parts: { month: 5, day: 14, calendar: "julian" } });
    const [offer] = await noteFactOffers({ library, project });
    expect(offer).toMatchObject({ year: 1872, date: { month: 5, day: 14, calendar: "julian" } });
    const next = await addNoteFact({ library, project, offer });
    expect(next.people[0].events.find((e) => e.fromRecordId === N.record.id)).toMatchObject({ year: 1872, month: 5, day: 14, calendar: "julian" });
    const d = await setup({ kind: "death" });
    const [o2] = await noteFactOffers({ library: d.library, project: d.project });
    expect((await addNoteFact({ library: d.library, project: d.project, offer: o2 })).people[0].death).not.toHaveProperty("month");   // a year only stays a year
  });

  it("an event of the same kind within a year is attached to instead; Not this one hides the offer", async () => {
    const { library, project } = await setup({ person: { events: [{ id: "e1", year: 1873, label: "Marries Ana", type: "marriage" }] } });
    const [offer] = await noteFactOffers({ library, project });
    expect(offer).toMatchObject({ action: "attach", factKind: "event", factId: "e1", stance: "supports", existingYear: 1873 });
    const next = await addNoteFact({ library, project, offer });
    expect(next.people[0].events).toHaveLength(1);
    expect(next.people[0].events[0].assertionIds).toHaveLength(2);
    const f2 = await setup();
    const [o2] = await noteFactOffers({ library: f2.library, project: f2.project });
    expect(await noteFactOffers({ library: f2.library, project: skipNoteFact(f2.project, o2.key) })).toEqual([]);
  });

  it("a death stamp fills an empty death, or is attached to the death there (contradicting another year)", async () => {
    let fx = await setup({ kind: "death" });
    let [offer] = await noteFactOffers({ library: fx.library, project: fx.project });
    expect(offer).toMatchObject({ action: "fill-death", year: 1890 });
    const next = await addNoteFact({ library: fx.library, project: fx.project, offer });
    expect(next.people[0].death).toMatchObject({ year: 1890, place: "Ploiești" });
    expect(next.people[0].death.assertionIds).toHaveLength(2);
    fx = await setup({ kind: "death", person: { death: { year: 1895 } } });
    [offer] = await noteFactOffers({ library: fx.library, project: fx.project });
    expect(offer).toMatchObject({ action: "attach", factKind: "death", stance: "contradicts", existingYear: 1895 });
    const n2 = await addNoteFact({ library: fx.library, project: fx.project, offer });
    expect(n2.people[0].death.year).toBe(1895);
    expect(n2.conclusionEvidence.every((c) => c.stance === "contradicts")).toBe(true);
  });

  it("nothing for a person not accepted, or for an ordinary entry", async () => {
    const { library, project, A } = await setup();
    const candidateOnly = { ...project, personaLinks: [] };
    expect(await noteFactOffers({ library, project: candidateOnly })).toEqual([]);
    const l = addLink(project, { personId: "t1", personaId: by(A, "Ion Popa").id });
    const withEntry = decideLink(l.project, l.link.id, "accepted", { decidedBy: "user" }).project;
    expect((await noteFactOffers({ library, project: withEntry })).map((o) => o.kind)).toEqual(["marriage"]);
  });
});

describe("From stamps and notes, in Matches", () => {
  it("offers the stamp's marriage for the accepted person; Confirm and add puts it on the timeline and the offer goes", async () => {
    const { render, screen, fireEvent, waitFor, cleanup, within } = await import("@testing-library/react");
    const React = (await import("react")).default;
    const MatchesSection = (await import("../components/evidence/MatchesSection.jsx")).default;
    const { library, project } = await setup();
    let latest = project;
    function Harness() {
      const [p, setP] = React.useState(project);
      const change = (fn) => setP((cur) => { latest = typeof fn === "function" ? fn(cur) : fn; return latest; });
      return <MatchesSection library={library} project={p} onProjectChange={change} onOpen={() => {}} />;
    }
    render(<Harness />);
    const row = await screen.findByTestId("note-fact");
    expect(row.textContent).toMatch(/Ion Popa — Marriage \(stamp on the baptism of 1850\) · 1872 · Ploiești/);
    fireEvent.click(within(row).getByRole("button", { name: "Confirm and add" }));
    await waitFor(() => expect(screen.queryByTestId("note-fact")).toBeNull());
    expect(screen.getByTestId("matches-status").textContent).toMatch(/Added to Ion Popa's timeline: Marriage \(stamp on the baptism of 1850\), 1872/);
    expect(latest.people[0].events.map((e) => [e.year, e.type])).toEqual([[1872, "marriage"]]);
    cleanup();
  });
});
