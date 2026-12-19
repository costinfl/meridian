import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { memoryDeviceStorage } from "./ingestHelpers.js";
import { freshStorage } from "./evidenceHelpers.js";
import { searchLibrary } from "./searchHelpers.js";
import { fakeEmbedder } from "./semanticHelpers.js";
import EvidencePage from "../components/evidence/EvidencePage.jsx";
import MatchesSection from "../components/evidence/MatchesSection.jsx";
import { MEANING_SETTING } from "../components/evidence/SearchSection.jsx";
import { createSearchClient } from "../workers/searchClient.js";
import { addLink } from "../conclusions/personaLinks.js";
import { MATCH_METHOD } from "../conclusions/matching.js";
import { personaSentences, personNoteTexts } from "../search/passages.js";
import { compareMeaning, MATCH_MEANING_MIN } from "../search/semantic.js";

// the model of search by meaning is never loaded in tests: the fake one stands in
vi.mock("../workers/embedder.js", async () => {
  const { fakeEmbedder: fake } = await import("./semanticHelpers.js");
  return { MEANING_MODEL: "test-model", MEANING_MODEL_MB: 330, MEANING_MODEL_HOST: "huggingface.co", loadEmbedder: async () => fake() };
});

afterEach(() => cleanup());
beforeEach(() => {
  globalThis.URL.createObjectURL = vi.fn(() => "blob:page");
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("PR #50 review (a): a record found by meaning opens the record itself", () => {
  it("opens the page on Records with the record's box selected", async () => {
    const { storage, record } = await searchLibrary({ storage: memoryDeviceStorage(freshStorage()) });
    await storage.putSetting(MEANING_SETTING, { on: true });
    render(<EvidencePage storage={storage} project={null} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("meaning-status").textContent).toMatch(/^Search by meaning on/), { timeout: 4000 });
    fireEvent.change(screen.getByLabelText("Search for"), { target: { value: "who died" } });
    fireEvent.click(within(screen.getByTestId("search-section")).getByRole("button", { name: "Search" }));
    const hit = (await screen.findAllByTestId("meaning-hit")).find((h) => /· record/.test(h.textContent));
    expect(hit.textContent).toMatch(/Death, la douădieci/);
    fireEvent.click(hit);
    const ws = await screen.findByTestId("text-review");
    expect(within(ws).getByRole("tab", { name: "Records" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(within(ws).getAllByTestId("record-card").some((c) => c.style.border.includes("138, 48, 51") || c.style.border.includes("#8A3033"))).toBe(true));
    expect(record.record.regionIds).toHaveLength(1);
  });
});

describe("PR #50 review (b): meaning as a reason in Matches", () => {
  it("a record person's values (without names) and a person's notes are what is compared", async () => {
    const { library } = await searchLibrary();
    const s = personaSentences(await library.searchIndex.snapshot());
    const texts = [...s.values()];
    expect(texts).toContainEqual(["informantFor: nepotu mortei", "occupation: profesoru"]);   // each value alone; the relation as written carries meaning too
    expect(texts).toContainEqual(["religion: Catolică"]);
    expect(texts.flat().join(" ")).not.toMatch(/age:|residence:|Craiova|Death|informant,|1866/);   // no kind, date, role, age or place
    expect(texts.join(" ")).not.toMatch(/Cristescu|Loti|Drăgoiescu/);
    const project = { people: [{ id: "p1", name: "C. Cristescu", birth: { id: "b", year: 1834 }, events: [{ id: "e1", label: "Moves", year: 1860 }, { id: "e2", label: "Prize", year: 1870, note: "won a prize" }], periods: [{ id: "r1", label: "Teacher at the gymnasium" }] }],
      annotations: [{ id: "a1", laneKey: "p:p1", title: "Gap", note: "unknown years" }], proofNotes: [{ id: "n1", subjects: [{ kind: "fact", id: "r1" }], text: "two records call him profesor" }] };
    expect(personNoteTexts(project, "p1")).toEqual(["Prize. won a prize", "Teacher at the gymnasium", "Gap. unknown years", "two records call him profesor"]);
    expect(personNoteTexts(project, "nobody")).toEqual([]);
  });

  it("compareMeaning keeps the best note of each pair from MATCH_MEANING_MIN, and stores the vectors", async () => {
    const { library } = await searchLibrary();
    const emb = fakeEmbedder();
    const pairs = [{ id: "x", values: ["informantFor: vecin cu morta", "occupation: profesoru"], notes: ["won a prize", "Teacher at the gymnasium"] }, { id: "y", values: ["religion: Catolică"], notes: ["won a prize"] }];
    const r = await compareMeaning({ library, embedder: emb, pairs });
    expect(r.map((x) => x.id)).toEqual(["x"]);
    expect(r[0]).toMatchObject({ note: "Teacher at the gymnasium", value: "profesoru" });
    expect(r[0].score).toBeGreaterThanOrEqual(MATCH_MEANING_MIN);
    const n = emb.calls.length;
    await compareMeaning({ library, embedder: emb, pairs });
    expect(emb.calls.length).toBe(n);   // from the store
  });

  it("a proposal says when the record agrees in meaning with your notes, only when search by meaning is on; the score is unchanged", async () => {
    const { library, storage } = await searchLibrary({ storage: memoryDeviceStorage(freshStorage()) });
    const snapshot = await library.searchIndex.snapshot();
    const cristescu = snapshot.personas.find((p) => p.nameAsWritten === "Constandin Cristescu");
    let project = { id: "pr", people: [{ id: "p1", name: "Constantin Cristescu", sex: "male", birth: { id: "b", year: 1834 }, events: [], periods: [{ id: "r1", label: "Teacher at the gymnasium" }], groups: [], media: [] }], personaLinks: [], settings: {} };
    project = addLink(project, { personId: "p1", personaId: cristescu.id, method: MATCH_METHOD, score: 0.91, signals: { given: 1, surname: 1 } }).project;
    const client = createSearchClient({ library, useWorker: false, loadEmbedder: async () => fakeEmbedder() });
    const spy = vi.spyOn(client, "call");
    function Harness() { const [p, setP] = useState(project); return <MatchesSection library={library} storage={storage} project={p} onProjectChange={(fn) => setP((x) => fn(x))} searchClient={client} />; }

    const off = render(<Harness />);
    await screen.findByTestId("match-candidate");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("meaning-reason")).toBeNull();
    expect(spy).not.toHaveBeenCalled();                     // off: the model is not asked
    off.unmount();

    await storage.putSetting(MEANING_SETTING, { on: true });
    render(<Harness />);
    const reason = await screen.findByTestId("meaning-reason");
    expect(reason.textContent).toBe(" · the record's “profesoru” agrees in meaning with your note “Teacher at the gymnasium”");
    expect(screen.getByLabelText("score 0.91")).toBeTruthy();
  });
});
