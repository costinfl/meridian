import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { resolveFixture } from "./resolveHelpers.js";
import { runMatching } from "../workers/resolveClient.js";
import { personaProfiles, personDraft } from "../resolve/profiles.js";
import {
  waitingMatches, openGroups, acceptMatch, rejectMatch, linkMatchTo, createPersonFromPersonas, linkGroupTo,
  dismissGroup, removeFromGroup, variantSuggestions, MATCH_METHOD,
} from "../conclusions/matching.js";
import { currentLinks, linksOfPersona, addLink, decideLink } from "../conclusions/personaLinks.js";
import { createProject } from "../models/project.js";
import MatchesSection from "../components/evidence/MatchesSection.jsx";

afterEach(() => cleanup());
beforeEach(() => { globalThis.URL.createObjectURL = vi.fn(() => "blob:x"); globalThis.URL.revokeObjectURL = vi.fn(); });

async function setup({ variants = true } = {}) {
  const fx = await resolveFixture();
  if (variants) await fx.library.nameVariants.add({ canonical: "Ion", variant: "Ioan" });
  const project = { ...createProject("T"), people: fx.people, families: fx.families };
  const key = Object.fromEntries(Object.entries(fx.personas).map(([k, p]) => [p.id, k]));
  return { fx, project, key, id: (k) => fx.personas[k].id };
}
const statusOf = (p, personaId) => linksOfPersona(p, personaId).map((l) => `${l.personId}:${l.status}`).sort();

describe("Matches review logic (P9.T4)", () => {
  it("accept, reject, link to someone else, create a person, group to a person, dismiss; variant suggestions", async () => {
    const { fx, project, key, id } = await setup();
    let p = (await runMatching({ library: fx.library, project })).apply(project).project;
    const waiting = () => waitingMatches(currentLinks(p));
    const linkOf = (k) => waiting().find((l) => key[l.personaId] === k);

    // accept
    p = acceptMatch(p, linkOf("m1875.groom").id, { decidedBy: "me" }).project;
    expect(statusOf(p, id("m1875.groom"))).toEqual(["t3:accepted"]);
    expect(() => acceptMatch(p, linkOf("m1875.bride").id, {})).toThrow(/decidedBy/);
    // reject: never again
    p = rejectMatch(p, linkOf("d1890.informant").id, { decidedBy: "me" }).project;
    expect(statusOf(p, id("d1890.informant"))).toEqual(["t3:rejected"]);
    const again = await runMatching({ library: fx.library, project: p, full: true });
    expect(again.result.proposals.some((x) => x.personaId === id("d1890.informant") && x.personId === "t3")).toBe(false);
    // link to someone else: the proposal is rejected, the chosen person accepted
    p = linkMatchTo(p, linkOf("b1852.child").id, "t3", { decidedBy: "me" }).project;
    expect(statusOf(p, id("b1852.child"))).toEqual(["t3:accepted", "t6:rejected"]);
    // create a new person from a proposal's persona: the proposal is rejected, the new person accepted
    const before = p.people.length;
    const draft = personDraft([personaProfiles(await fx.library.searchIndex.snapshot()).get(id("d1890.deceased"))]);
    expect(draft).toMatchObject({ name: "Dumitru Hariton", deathYear: 1890 });
    expect(draft.birthYear).toBeGreaterThanOrEqual(1819);
    const created = createPersonFromPersonas(p, [id("d1890.deceased")], draft, { decidedBy: "me" });
    p = created.project;
    expect(p.people).toHaveLength(before + 1);
    expect(created.person).toMatchObject({ name: "Dumitru Hariton", birth: { year: draft.birthYear }, death: { year: 1890 } });
    expect(statusOf(p, id("d1890.deceased"))).toEqual([`${created.person.id}:accepted`, "t1:rejected"]);

    // the group (Ana Popescu twice): link all to a person
    const g = openGroups(p)[0];
    expect(g.personaIds.map((x) => key[x]).sort()).toEqual(["b1850.godparent", "m1875.witness"]);
    const q = linkGroupTo(p, g.id, "t6", { decidedBy: "me" }).project;
    expect(openGroups(q)).toEqual([]);
    expect(g.personaIds.map((x) => statusOf(q, x))).toEqual([["t6:accepted"], ["t6:accepted"]]);
    // or: one is not the same -> the group closes (only one left) and the pair is remembered
    const r = removeFromGroup(p, g.id, g.personaIds[0], { decidedBy: "me" }).project;
    expect(openGroups(r)).toEqual([]);
    expect(r.matchDismissed).toHaveLength(1);
    // or: dismissed altogether
    const d = dismissGroup(p, g.id, { decidedBy: "me" }).project;
    expect((await runMatching({ library: fx.library, project: d, full: true })).result.groups).toEqual([]);
    // or: a new person from the group
    const profs = personaProfiles(await fx.library.searchIndex.snapshot());
    const n = createPersonFromPersonas(p, g.personaIds, personDraft(g.personaIds.map((x) => profs.get(x))), { decidedBy: "me", groupId: g.id });
    expect(n.person.name).toBe("Ana Popescu");
    expect(n.person.birth.year).toBeGreaterThanOrEqual(1825);                          // from the witness's stated age (48 in 1875)
    expect(openGroups(n.project)).toEqual([]);

    // variant suggestions: only different spellings not already paired
    expect(variantSuggestions("Iohannes Hariton", "Ion Hariton", [])).toEqual([{ canonical: "Ion", variant: "Iohannes", kind: "given" }]);
    expect(variantSuggestions("Ioan Haritonu", "Ion Hariton", [{ canonical: "Ion", variant: "Ioan" }])).toEqual([{ canonical: "Hariton", variant: "Haritonu", kind: "surname" }]);
    expect(variantSuggestions("Ion Hariton", "Ion Hariton", [])).toEqual([]);
    expect(variantSuggestions("Elena Băltăceanu", "Elena Hariton (b. Băltăceanu)", [])).toEqual([]);        // her maiden name
    expect(variantSuggestions("Elena Hariton", "Elena Băltăceanu", [])).toEqual([]);                          // another surname, not a spelling
    expect(variantSuggestions("Elena Baltaceanul", "Elena Hariton (b. Băltăceanu)", [])).toEqual([{ canonical: "Băltăceanu", variant: "Baltaceanul", kind: "surname" }]);
  });
});

let latestProject = null;   // the Harness's project, for checks
function Harness({ library, initial, onOpen }) {
  const [project, setProject] = useState(initial);
  latestProject = project;
  return <MatchesSection library={library} project={project} onOpen={onOpen} onProjectChange={(fn) => setProject((p) => fn(p))} />;
}

describe("Matches section (P9.T4)", () => {
  it("finds matches, shows them side by side with signals, accepts, rejects, suggests a variant, creates a person from a group", async () => {
    const { fx, project } = await setup();
    const onOpen = vi.fn();
    render(<Harness library={fx.library} initial={project} onOpen={onOpen} />);
    expect(screen.getByTestId("matches-status").textContent).toBe("Not run yet.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Find matches" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(11));
    await waitFor(() => expect(screen.getByTestId("matches-status").textContent).toMatch(/^Compared \d+ pairs · 11 proposed · 1 group/));
    const top = screen.getAllByTestId("match-candidate")[0];
    expect(within(top).getByTestId("match-signals").textContent).toMatch(/given name 1\.00 · surname 1\.00/);

    // accept the 1877 father "Iohannes Hariton" -> Ion Hariton: a variant is suggested
    const iohannes = screen.getAllByTestId("match-candidate").find((c) => /“Iohannes Hariton”/.test(c.textContent));
    expect(iohannes.textContent).toMatch(/Ion Hariton/);
    fireEvent.click(within(iohannes).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(10));
    const sugg = await screen.findByTestId("variant-suggestions");
    fireEvent.click(within(sugg).getByRole("button", { name: "Add name variant Ion – Iohannes" }));
    await waitFor(() => expect(within(sugg).queryByRole("button", { name: "Add name variant Ion – Iohannes" })).toBeNull());
    expect((await fx.library.nameVariants.list()).some((v) => v.variant === "Iohannes" && v.origin === "learned")).toBe(true);
    // the Name variants screen's suggestions for Ion Hariton's names are offered too (PR #51 review, a)
    expect(within(sugg).getByTestId("person-variant-suggestions")).toBeTruthy();
    expect(sugg.textContent).toMatch(/Hariton – Haritonu · surnames · the same name with another ending/);
    fireEvent.click(within(sugg).getByRole("button", { name: "Pair Hariton – Haritonu" }));
    await waitFor(async () => expect((await fx.library.nameVariants.list()).find((v) => v.variant === "Haritonu")).toMatchObject({ origin: "suggested", kind: "surname" }));
    // Not a pair goes into the project (it travels with the bundle) (PR #51 review, b)
    while (screen.queryByTestId("variant-suggestions")) {
      const b = within(screen.getByTestId("variant-suggestions")).queryAllByRole("button", { name: "Not a pair" })[0];
      if (!b) { fireEvent.click(within(screen.getByTestId("variant-suggestions")).getAllByRole("button", { name: /^Ignore/ })[0]); continue; }
      fireEvent.click(b);
      await waitFor(() => expect(latestProject.settings.nameVariantsNotPairs?.length).toBeGreaterThan(0));
    }

    // reject one, filter by score
    const one = screen.getAllByTestId("match-candidate")[0];
    fireEvent.click(within(one).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(9));
    fireEvent.change(screen.getByLabelText("Filter by score"), { target: { value: "0.7" } });
    expect(screen.queryAllByTestId("match-candidate").every((c) => /0\.7\d →/.test(c.textContent))).toBe(true);
    fireEvent.change(screen.getByLabelText("Filter by score"), { target: { value: "" } });

    // the group: create a new person
    const group = screen.getByTestId("match-group");
    expect(group.textContent).toMatch(/2 records/);
    expect(within(group).getByTestId("group-reasons").textContent).toBe("Grouped because: ages or dates agree");   // why it was formed (Phase 9 close-out)
    fireEvent.click(within(group).getByRole("button", { name: "Create new person from these" }));
    await waitFor(() => expect(screen.queryByTestId("match-group")).toBeNull());
    expect(screen.getByTestId("matches-status").textContent).toMatch(/New person created: Ana Popescu/);

    // open a page from a candidate
    fireEvent.click(within(screen.getAllByTestId("match-candidate")[0]).getByRole("button", { name: "Open page" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ pageId: expect.any(String) }));

    // a second run proposes nothing new
    fireEvent.click(screen.getByRole("button", { name: "Find matches" }));
    await waitFor(() => expect(screen.getByTestId("matches-status").textContent).toMatch(/· 0 proposed/));
    // the run reloads after its message: wait for it, or it updates React after the test environment is gone
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
  });
});

describe("a fact from the accepted record, in Matches (PR #38 review, b)", () => {
  it("accepting the groom of a marriage offers the Marriage event the person lacks; the click adds it; Undo takes it off", async () => {
    const { fx, project } = await setup();
    render(<Harness library={fx.library} initial={project} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Find matches" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate").length).toBeGreaterThan(0));
    const groom = screen.getAllByTestId("match-candidate").find((c) => /“Ioan Haritonu”/.test(c.textContent) && /Ion Hariton/.test(c.textContent));
    fireEvent.click(within(groom).getByRole("button", { name: "Accept" }));
    const card = await screen.findByTestId("record-fact");
    expect(card.textContent).toMatch(/^The marriage gives Ion Hariton a marriage the timeline doesn't have: 1875\./);
    fireEvent.click(within(card).getByRole("button", { name: "Add Marriage from this record" }));
    await waitFor(() => expect(screen.getByTestId("record-fact").textContent).toMatch(/^Added Marriage to Ion Hariton's timeline: 1875\. The record is attached as its evidence\./));
    const ion = () => latestProject.people.find((p) => p.id === "t3");
    expect(ion().events).toEqual([expect.objectContaining({ label: "Marriage", type: "marriage", year: 1875, month: 10, day: 12, calendar: "julian", fromRecordId: expect.any(String) })]);
    fireEvent.click(within(screen.getByTestId("record-fact")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByTestId("record-fact").textContent).toBe("Undone. The record's values stay confirmed."));
    expect(ion().events).toEqual([]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
  });
});

describe("relatives from the accepted record, in Matches (2026-12-17)", () => {
  it("accepting Ion Popescu as the 1852 child offers his father as a new person; the click makes and links him; Undo takes him off", async () => {
    const { fx, project } = await setup();
    render(<Harness library={fx.library} initial={project} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Find matches" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate").length).toBeGreaterThan(0));
    const child = screen.getAllByTestId("match-candidate").find((c) => /“Ion”/.test(c.textContent) && /Ion Popescu/.test(c.textContent) && /1852/.test(c.textContent));
    fireEvent.click(within(child).getByRole("button", { name: "Accept" }));
    const card = await screen.findByTestId("record-relatives");
    expect(card.textContent).toMatch(/^The baptism names relatives of Ion Popescu the timeline doesn't have:/);
    fireEvent.click(within(card).getByRole("button", { name: "Add Vasile Popescu as father (new person)" }));
    await waitFor(() => expect(screen.getByTestId("record-relatives").textContent).toMatch(/Added Vasile Popescu as Ion Popescu's father\. New person made from the record and linked to it\./));
    const ion = () => latestProject.people.find((p) => p.id === "t6");
    const vasile = latestProject.people.find((p) => p.name === "Vasile Popescu");
    expect(vasile).toMatchObject({ sex: "M" });
    expect(ion().fatherId).toBe(vasile.id);
    expect(currentLinks(latestProject).some((l) => l.personId === vasile.id && l.status === "accepted")).toBe(true);
    fireEvent.click(within(screen.getByTestId("record-relatives")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByTestId("record-relatives").textContent).toMatch(/Undone\./));
    expect(latestProject.people.some((p) => p.name === "Vasile Popescu")).toBe(false);
    expect(ion().fatherId ?? null).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
  });
});

describe("Undo an accepted link (Phase 9 review)", () => {
  it("Unlink rejects it and restores the candidates rejected only because of it; Back to waiting reopens it", async () => {
    const { fx, project, id } = await setup();
    const { addLink } = await import("../conclusions/personaLinks.js");
    const { unlinkMatch, acceptedLinks } = await import("../conclusions/matching.js");
    let p = (await runMatching({ library: fx.library, project })).apply(project).project;
    // a second candidate for the 1850 child, then accept the first: the second is rejected as "another person accepted"
    p = addLink(p, { personId: "t6", personaId: id("b1850.child"), method: "manual" }).project;
    const first = currentLinks(p).find((l) => l.personaId === id("b1850.child") && l.personId === "t3");
    p = acceptMatch(p, first.id, { decidedBy: "me" }).project;
    expect(statusOf(p, id("b1850.child"))).toEqual(["t3:accepted", "t6:rejected"]);
    const accepted = acceptedLinks(p)[0];
    expect(accepted.personaId).toBe(id("b1850.child"));
    // unlink (wrong): t3 rejected for good, t6 back to waiting
    const u = unlinkMatch(p, accepted.id, { decidedBy: "me" });
    expect(u.reopened).toBe(1);
    expect(statusOf(u.project, id("b1850.child"))).toEqual(["t3:rejected", "t6:candidate"]);
    const again = await runMatching({ library: fx.library, project: u.project, full: true });
    expect(again.result.proposals.some((x) => x.personaId === id("b1850.child") && x.personId === "t3")).toBe(false);
    // history kept: every decision is a new link
    expect(u.project.personaLinks.length).toBeGreaterThan(p.personaLinks.length);
    // back to waiting instead
    const w = unlinkMatch(p, accepted.id, { decidedBy: "me", wrong: false });
    expect(statusOf(w.project, id("b1850.child"))).toEqual(["t3:candidate", "t6:candidate"]);
    expect(() => unlinkMatch(w.project, accepted.id, { decidedBy: "me" })).toThrow(/No accepted link/);
    expect(() => unlinkMatch(p, accepted.id, {})).toThrow(/decidedBy/);
  });

  it("the Linked list in Matches unlinks", async () => {
    const { fx, project } = await setup();
    render(<Harness library={fx.library} initial={project} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Find matches" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(11));
    fireEvent.click(within(screen.getAllByTestId("match-candidate")[0]).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(10));
    const list = screen.getByTestId("linked-list");
    expect(list.querySelector("summary").textContent).toMatch(/\(1\)/);
    const idle = () => waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false), { timeout: 4000 });
    await idle();                                                                     // the first run has finished
    fireEvent.click(within(list).getByRole("button", { name: "Back to waiting" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(11));
    expect(screen.getByTestId("linked-list").querySelector("summary").textContent).toMatch(/\(0\)/);
    // Matches is rechecked at once (reviewer decision, 2026-12-15): nothing new here, the pairs already have links
    await waitFor(() => expect(screen.getByTestId("matches-status").textContent).toMatch(/^Back to waiting\. Rechecked: Compared [\d,]+ pairs · 0 proposed/), { timeout: 4000 });
    await idle();
    // Unlink (wrong): the pair is rejected; the record person's other candidates stay waiting, and the recheck runs too
    fireEvent.click(within(screen.getAllByTestId("match-candidate")[0]).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(10));
    fireEvent.click(within(screen.getByTestId("linked-list")).getByRole("button", { name: "Unlink (wrong)" }));
    await waitFor(() => expect(screen.getByTestId("matches-status").textContent).toMatch(/^Unlinked; this pair will not be proposed again\. Rechecked: /), { timeout: 4000 });
    await idle();
    expect(screen.getAllByTestId("match-candidate")).toHaveLength(10);
  });
});

describe("Matches is rechecked after Unlink and Back to waiting (reviewer decision, 2026-12-15)", () => {
  it("a record person freed from a wrong link is proposed for the right person at once", async () => {
    const { fx, project } = await setup();
    // what a run would propose (not applied): take one pair, and link its record person by hand to someone else
    const [pair] = (await runMatching({ library: fx.library, project })).result.proposals;
    const wrong = project.people.find((p) => p.id !== pair.personId);
    let p = addLink(project, { personId: wrong.id, personaId: pair.personaId }).project;
    p = decideLink(p, currentLinks(p)[0].id, "accepted", { decidedBy: "user" }).project;
    let latest = p;
    function Spy() { const [proj, setProj] = useState(p); latest = proj; return <MatchesSection library={fx.library} project={proj} onProjectChange={(fn) => setProj((x) => fn(x))} />; }
    render(<Spy />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    expect(screen.getByTestId("matches-status").textContent).toBe("Not run yet.");
    fireEvent.click(within(screen.getByTestId("linked-list")).getByRole("button", { name: "Back to waiting" }));
    await waitFor(() => expect(screen.getByTestId("matches-status").textContent).toMatch(/^Back to waiting\. Rechecked: Compared [\d,]+ pairs · [1-9]\d* proposed/), { timeout: 4000 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    const links = currentLinks(latest).filter((l) => l.personaId === pair.personaId);
    expect(links.find((l) => l.personId === pair.personId)).toMatchObject({ status: "candidate", method: "entity-resolution" });   // proposed for the right person
    expect(links.find((l) => l.personId === wrong.id)).toMatchObject({ status: "candidate", reopenedBy: "user" });                 // the undone link waits too
  });

  it("a link made by hand and put back to waiting is listed among the proposals, marked by hand (reviewer decision, 2026-12-15)", async () => {
    const { fx, project } = await setup();
    const [pair] = (await runMatching({ library: fx.library, project })).result.proposals;
    const person = project.people.find((x) => x.id !== pair.personId);
    let p = addLink(project, { personId: person.id, personaId: pair.personaId }).project;   // by hand
    p = decideLink(p, currentLinks(p)[0].id, "accepted", { decidedBy: "user" }).project;
    expect(waitingMatches(currentLinks(p))).toHaveLength(0);
    let latest = p;
    function Spy() { const [proj, setProj] = useState(p); latest = proj; return <MatchesSection library={fx.library} project={proj} onProjectChange={(fn) => setProj((x) => fn(x))} />; }
    render(<Spy />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    fireEvent.click(within(screen.getByTestId("linked-list")).getByRole("button", { name: "Back to waiting" }));
    await waitFor(() => expect(screen.getByTestId("matches-status").textContent).toMatch(/Rechecked:/), { timeout: 4000 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Find matches" }).disabled).toBe(false));
    expect(waitingMatches(currentLinks(latest)).some((l) => l.personId === person.id && l.method === "manual")).toBe(true);
    // listed first, marked by hand, without a score
    const first = screen.getAllByTestId("match-candidate")[0];
    expect(within(first).getByTestId("by-hand").textContent).toBe("by hand →");
    expect(within(first).queryByLabelText(/^score/)).toBeNull();
    // a score band hides it; any score shows it again
    fireEvent.change(screen.getByLabelText("Filter by score"), { target: { value: "0.9" } });
    expect(screen.queryByTestId("by-hand")).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter by score"), { target: { value: "" } });
    // Accept links it again
    fireEvent.click(within(screen.getAllByTestId("match-candidate")[0]).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(currentLinks(latest).find((l) => l.personaId === pair.personaId && l.personId === person.id)?.status).toBe("accepted"));
    expect(screen.queryByTestId("by-hand")).toBeNull();
  });
});

describe("a common name says so (PR #49 review, b)", () => {
  it("a proposal with many namesakes of that age carries the count and Matches shows it", async () => {
    const { fx, project } = await setup();
    let p = (await runMatching({ library: fx.library, project })).apply(project).project;
    const first = waitingMatches(currentLinks(p))[0];
    p = { ...p, personaLinks: p.personaLinks.map((l) => (l.id === first.id ? { ...l, signals: { ...l.signals, namesakes: 12 } } : l)) };
    render(<Harness library={fx.library} initial={p} />);
    const line = await screen.findByTestId("common-name");
    expect(line.textContent).toBe(" · a common name: 12 namesakes of that age in your records; check with care");
    expect(screen.getAllByTestId("common-name")).toHaveLength(1);
  });

  it("a long waiting list shows 20 at a time, with Show more (large-library performance, 2026-12-19)", async () => {
    const { fx, project } = await setup();
    let p = project;
    for (const person of fx.people) for (const persona of Object.values(fx.personas)) p = addLink(p, { personId: person.id, personaId: persona.id, method: MATCH_METHOD, score: 0.5 }).project;
    const total = waitingMatches(currentLinks(p)).length;
    expect(total).toBeGreaterThan(20);
    render(<Harness library={fx.library} initial={p} />);
    await waitFor(() => expect(screen.getAllByTestId("match-candidate")).toHaveLength(20));
    expect(screen.getByTestId("waiting-more").textContent).toBe(`Show more (${total - 20})`);
    fireEvent.click(screen.getByTestId("waiting-more"));
    expect(screen.getAllByTestId("match-candidate")).toHaveLength(Math.min(40, total));
  });
});
