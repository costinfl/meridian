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
  it("a birth shows its source and the citation", () => {
    open("birth", { year: 1850, sourceId: reg.id, citations });
    expect(screen.getByText("Registre Săhăteni")).toBeTruthy();
    expect(screen.getByTestId("fact-citation").textContent).toBe("Where: f. 12v · Says: “Ion: născut la 2 mai 1850”");
  });
  it("an event shows it under its source in view and edit; choosing another source drops it on save", () => {
    const item = { id: "e1", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citations };
    open("event", item, "view");
    expect(screen.getByTestId("fact-citation").textContent).toMatch(/^Where: f\. 12v/);
    cleanup();
    const saved = [];
    open("event", item, "edit", saved);
    expect(screen.getByTestId("fact-citation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.citations).toBeUndefined();     // kept as they are
    fireEvent.change(screen.getByDisplayValue("Registre Săhăteni"), { target: { value: other.id } });
    expect(screen.queryByTestId("fact-citation")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values).toMatchObject({ sourceId: other.id, citations: [] });
  });
  it("every citation is listed, another source by its title; choosing another source keeps the other sources' citations", () => {
    const item = { id: "e3", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citations: [citation, { sourceId: other.id, page: "p. 4", text: "" }] };
    const saved = [];
    open("event", item, "edit", saved);
    expect(screen.getAllByTestId("fact-citation").map((n) => n.textContent)).toEqual(["Where: f. 12v · Says: “Ion: născut la 2 mai 1850”", "Letters — Where: p. 4"]);
    fireEvent.change(screen.getByDisplayValue("Registre Săhăteni"), { target: { value: other.id } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.citations).toEqual([{ sourceId: other.id, page: "p. 4", text: "" }]);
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
