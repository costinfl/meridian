import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ItemModal } from "../components/ItemModal.jsx";
import { createSource } from "../models/project.js";

afterEach(() => cleanup());

// GEDCOM 7.0 import (2026-12-19): a fact keeps where in its source and what it says, from the file's citation.
const reg = createSource({ title: "Registre Săhăteni" }), other = createSource({ title: "Letters" });
const citation = { page: "f. 12v", text: "Ion: născut la 2 mai 1850" };
const open = (kind, item, mode = "edit", saved = []) => render(<ItemModal descriptor={{ mode, kind, laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item, id: item.id }}
  sources={[reg, other]} onSave={(x) => saved.push(x)} onDelete={() => {}} onClose={() => {}} />);

describe("a fact's citation in the editor", () => {
  it("a birth shows its source and the citation", () => {
    open("birth", { year: 1850, sourceId: reg.id, citation });
    expect(screen.getByText("Registre Săhăteni")).toBeTruthy();
    expect(screen.getByTestId("fact-citation").textContent).toBe("Where: f. 12v · Says: “Ion: născut la 2 mai 1850”");
  });
  it("an event shows it under its source in view and edit; choosing another source drops it on save", () => {
    const item = { id: "e1", label: "Baptism", type: "birth", year: 1850, sourceId: reg.id, citation };
    open("event", item, "view");
    expect(screen.getByTestId("fact-citation").textContent).toMatch(/^Where: f\. 12v/);
    cleanup();
    const saved = [];
    open("event", item, "edit", saved);
    expect(screen.getByTestId("fact-citation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[0].values.citation).toBeUndefined();      // kept as it is
    fireEvent.change(screen.getByDisplayValue("Registre Săhăteni"), { target: { value: other.id } });
    expect(screen.queryByTestId("fact-citation")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved[1].values).toMatchObject({ sourceId: other.id, citation: null });
  });
  it("a fact without a citation shows none", () => {
    open("event", { id: "e2", label: "Moved", type: "note", year: 1901, sourceId: reg.id });
    expect(screen.queryByTestId("fact-citation")).toBeNull();
  });
});
