import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ItemModal } from "../components/ItemModal.jsx";
import { createSource } from "../models/project.js";

afterEach(() => cleanup());

// GEDCOM 7.0 import (2026-12-19): a fact keeps where in its source and what it says, from the file's citations: all
// of them (PR #54 review, a), each opening the page of its document when a GEDZIP brought one (b).
const reg = createSource({ title: "Registre Săhăteni" }), other = createSource({ title: "Letters" });
const citation = { sourceId: reg.id, page: "f. 12v", text: "Ion: născut la 2 mai 1850" };
const citations = [citation];
const open = (kind, item, mode = "edit", saved = [], evidence = null) => render(<ItemModal descriptor={{ mode, kind, laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item, id: item.id }}
  sources={[reg, other]} onSave={(x) => saved.push(x)} onDelete={() => {}} onClose={() => {}} evidence={evidence} />);

describe("a fact's citation in the editor", () => {
  it("a birth shows its source and the citation; in its editor the citation can be changed", () => {
    open("birth", { year: 1850, sourceId: reg.id, citations }, "view");
    expect(screen.getByText("Registre Săhăteni")).toBeTruthy();
    expect(screen.getByTestId("fact-citation").textContent).toBe("Where: f. 12v · Says: “Ion: născut la 2 mai 1850”");
    cleanup();
    const saved = [];
    open("birth", { year: 1850, sourceId: reg.id, citations }, "edit", saved);
    expect(screen.getByLabelText("Where in the source").value).toBe("f. 12v");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.citations).toBeUndefined();     // unchanged: not saved again
    fireEvent.change(screen.getByLabelText("Citation quality"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values.citations).toEqual([{ ...citation, quality: 2 }]);
  });
  it("an event shows it under its source in view and edit; choosing another source drops it on save", () => {
    const item = { id: "e1", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citations };
    open("event", item, "view");
    expect(screen.getByTestId("fact-citation").textContent).toMatch(/^Where: f\. 12v/);
    cleanup();
    const saved = [];
    open("event", item, "edit", saved);
    expect(screen.getAllByTestId("citation-row")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.citations).toBeUndefined();     // kept as they are
    fireEvent.change(screen.getAllByDisplayValue("Registre Săhăteni")[0], { target: { value: other.id } });   // the source picker
    expect(screen.queryByTestId("citation-row")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values).toMatchObject({ sourceId: other.id, citations: [] });
  });
  it("every citation is listed, another source by its title; choosing another source keeps the other sources' citations", () => {
    const item = { id: "e3", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citations: [citation, { sourceId: other.id, page: "p. 4", text: "" }] };
    const saved = [];
    open("event", item, "edit", saved);
    expect(screen.getAllByLabelText("Where in the source").map((n) => n.value)).toEqual(["f. 12v", "p. 4"]);
    fireEvent.change(screen.getAllByDisplayValue("Registre Săhăteni")[0], { target: { value: other.id } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.citations).toEqual([{ sourceId: other.id, page: "p. 4", text: "" }]);
  });
  it("every citation in view mode, another source by its title", () => {
    open("event", { id: "e6", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citations: [citation, { sourceId: other.id, page: "p. 4", text: "" }] }, "view");
    expect(screen.getAllByTestId("fact-citation").map((n) => n.textContent)).toEqual(["Where: f. 12v · Says: “Ion: născut la 2 mai 1850”", "Letters — Where: p. 4"]);
  });
  it("citations are added, changed and removed in the editor (PR #56 review, a)", () => {
    const saved = [];
    open("event", { id: "e7", label: "Marries Elena", type: "marriage", year: 1875, sourceId: reg.id }, "edit", saved);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a citation" }));
    fireEvent.change(screen.getByLabelText("Citation source"), { target: { value: other.id } });
    fireEvent.change(screen.getByLabelText("Where in the source"), { target: { value: " the invitation " } });
    fireEvent.change(screen.getByLabelText("What it says"), { target: { value: "Ion and Elena invite you" } });
    fireEvent.change(screen.getByLabelText("Citation quality"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values).toMatchObject({ sourceId: reg.id, citations: [{ sourceId: other.id, page: "the invitation", text: "Ion and Elena invite you", quality: 1 }] });
    fireEvent.click(screen.getByRole("button", { name: "Remove this citation" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values.citations).toBeUndefined();     // back to none, as it was
  });
  it("a birth without a source takes the first citation's; a fact without a picked source too", () => {
    const saved = [];
    open("birth", { year: 1850 }, "edit", saved);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a citation" }));
    fireEvent.change(screen.getByLabelText("Citation quality"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values).toMatchObject({ sourceId: reg.id, citations: [{ sourceId: reg.id, page: "", text: "", quality: 3 }] });
    cleanup();
    open("event", { id: "e8", label: "Moved", type: "note", year: 1901 }, "edit", saved);
    fireEvent.click(screen.getByRole("button", { name: "+ Add a citation" }));
    fireEvent.change(screen.getByLabelText("Citation source"), { target: { value: other.id } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values).toMatchObject({ sourceId: other.id, citations: [{ sourceId: other.id }] });
  });
  it("changing the citations of a fact checked as weak takes the check away", () => {
    const saved = [];
    open("event", { id: "e9", label: "Marries Elena", type: "marriage", year: 1875, sourceId: reg.id, weakChecked: true, citations: [{ ...citation, quality: 1 }] }, "edit", saved);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.weakChecked).toBeUndefined();
    fireEvent.change(screen.getByLabelText("Citation quality"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values).toMatchObject({ weakChecked: false, citations: [{ quality: 3 }] });
  });
  it("a citation's quality is shown (GEDCOM QUAY; PR #56 review)", () => {
    open("event", { id: "e5", label: "Marries Elena", type: "marriage", year: 1875, sourceId: reg.id, citations: [{ sourceId: reg.id, page: "", text: "", quality: 3 }, { sourceId: other.id, page: "the invitation", text: "", quality: 1 }] }, "view");
    expect(screen.getAllByTestId("fact-citation").map((n) => n.textContent)).toEqual(["Quality: direct evidence", "Letters — Where: the invitation · Quality: questionable"]);
  });
  it("a citation that shows a document's page opens it", () => {
    const opened = [];
    const item = { id: "e4", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citations: [{ ...citation, copyId: "c1", pageId: "pg1" }] };
    open("event", item, "view", [], { onAttach: () => {}, onOpenRecord: (x) => opened.push(x) });
    fireEvent.click(screen.getByRole("button", { name: "Open the page" }));
    expect(opened).toEqual([{ copyId: "c1", pageId: "pg1" }]);
    cleanup();
    open("birth", { year: 1850, sourceId: reg.id, citations: [{ ...citation, copyId: "c1" }] });   // without the evidence layer: no button
    expect(screen.queryByRole("button", { name: "Open the page" })).toBeNull();
  });
  it("a fact without a citation shows none", () => {
    open("event", { id: "e2", label: "Moved", type: "note", year: 1901, sourceId: reg.id });
    expect(screen.queryByTestId("fact-citation")).toBeNull();
  });
});
