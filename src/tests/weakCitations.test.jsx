import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { weakCitationFacts } from "../conclusions/weakCitations.js";
import ReviewSection from "../components/evidence/ReviewSection.jsx";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";

afterEach(() => cleanup());

// PR #56 review (b), 2026-12-19: facts whose every citation is questionable or unreliable are listed in To review.
const reg = { id: "s1", title: "Marriages 1875" }, papers = { id: "s2", title: "Family papers" };
const person = (over) => ({ id: "p1", name: "Ion Hariton", birth: {}, death: {}, events: [], periods: [], groups: [], ...over });
const ev = (id, citations, over = {}) => ({ id, label: "Marries Elena", type: "marriage", year: 1875, sourceId: citations[0]?.sourceId ?? null, citations, ...over });

describe("weakCitationFacts", () => {
  it("lists a fact only when every citation has a quality and none is better than questionable", () => {
    const project = { sources: [reg, papers], people: [person({
      birth: { year: 1850, sourceId: "s2", citations: [{ sourceId: "s2", page: "a letter", text: "", quality: 0 }] },
      events: [
        ev("e1", [{ sourceId: "s2", page: "the invitation", text: "", quality: 1 }], { verified: true }),
        ev("e2", [{ sourceId: "s2", page: "the invitation", text: "", quality: 1 }, { sourceId: "s1", page: "no. 7", text: "", quality: 3 }]),   // a register too
        ev("e3", [{ sourceId: "s2", page: "", text: "", quality: 1 }, { sourceId: "s1", page: "", text: "" }]),                                  // one not rated: not guessed
        ev("e4", []),
        ev("e5", [{ sourceId: "s2", page: "", text: "", quality: 2 }]),
      ] })] };
    const out = weakCitationFacts(project);
    expect(out.map((f) => [f.kind, f.itemId, f.label, f.verified])).toEqual([["birth", null, "Birth", false], ["event", "e1", "Marries Elena", true]]);
    expect(out[1]).toMatchObject({ personId: "p1", person: "Ion Hariton", when: "1875" });
    expect(weakCitationFacts({ people: [person({ events: [ev("e6", [], { sourceId: "s2" })] })] })).toEqual([]);   // a source alone has no quality
    expect(weakCitationFacts(null)).toEqual([]);
  });
});

describe("To review lists them", () => {
  it("with their citations and Open the fact", async () => {
    const library = createEvidenceLibrary(freshStorage());
    const project = { sources: [reg, papers], people: [person({ events: [ev("e1", [{ sourceId: "s2", page: "the invitation", text: "", quality: 1 }], { verified: true })] })] };
    const opened = [];
    render(<ReviewSection library={library} onOpen={() => {}} project={project} onOpenFact={(x) => opened.push(x)} />);
    const card = await screen.findByTestId("weak-citation-fact");
    expect(card.textContent).toMatch(/^Ion Hariton · Marries Elena 1875 · marked verified/);
    expect(card.textContent).toMatch(/Family papers, the invitation \(questionable\)/);
    fireEvent.click(screen.getByRole("button", { name: "Open the fact" }));
    expect(opened).toEqual([{ kind: "event", personId: "p1", itemId: "e1" }]);
  });
});
