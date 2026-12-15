import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import PageRecords from "../components/evidence/PageRecords.jsx";
import { notePage } from "./notesHelpers.js";
import { noteLinks } from "../evidence/index.js";

afterEach(() => cleanup());

async function show() {
  const fx = await notePage();
  const regions = await fx.library.pages.listRegions(fx.page.id);
  const onNoteLinked = vi.fn(), onSelectRegion = vi.fn();
  render(<PageRecords library={fx.library} page={fx.page} regions={regions} selectedRegionId={null} onSelectRegion={onSelectRegion}
    drawing={false} onDrawing={() => {}} imageUrl={null} onNoteLinked={onNoteLinked} />);
  await screen.findByTestId("note-suggestion");
  return { ...fx, onNoteLinked, onSelectRegion };
}

describe("stamps and margin notes on the Records tab", () => {
  it("suggests the entry beside the note and who it is about; Link shows 'Note on', the entry lists the note", async () => {
    const fx = await show();
    const strip = screen.getByTestId("note-suggestion");
    expect(within(strip).getByLabelText("Entry this note is on").selectedOptions[0].textContent).toBe("baptism · 1850 · Ion Popa (beside this note)");
    expect(within(strip).getByLabelText("Who the note is about").selectedOptions[0].textContent).toBe("Ion Popa (child)");
    expect(strip.textContent).toMatch(/Ioan Popa is/);
    fireEvent.click(within(strip).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(screen.getByTestId("note-on").textContent).toMatch(/Note on: baptism · 1850 · Ion Popa · about Ion Popa \(child\)/));
    expect(fx.onNoteLinked).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("entry-notes").textContent).toMatch(/Notes on this entry:\s*marriage · 1872 · Ioan Popa/);
    fireEvent.click(screen.getByRole("button", { name: "Show entry" }));
    expect(fx.onSelectRegion).toHaveBeenCalledWith(fx.regions.rA.id);
    // the link is not shown as a value row of the record
    expect(screen.queryByText("noteOn")).toBeNull();
    expect(screen.getByTestId("records-status").textContent).toMatch(/Linked: this note is on baptism · 1850 · Ion Popa/);
  });

  it("another entry and another person can be chosen; Unlink takes the link back", async () => {
    const fx = await show();
    const strip = screen.getByTestId("note-suggestion");
    fireEvent.click(within(strip).getByRole("button", { name: "Other entry…" }));
    await waitFor(() => expect(within(strip).getByLabelText("Entry this note is on").options.length).toBe(2));
    fireEvent.change(within(strip).getByLabelText("Entry this note is on"), { target: { value: fx.B.record.id } });
    await waitFor(() => expect(within(strip).getByLabelText("Who the note is about").selectedOptions[0].textContent).toBe("Maria Stan (child)"));
    fireEvent.change(within(strip).getByLabelText("Who the note is about"), { target: { value: "" } });   // nobody of the entry
    fireEvent.click(within(strip).getByRole("button", { name: "Link" }));
    await screen.findByTestId("note-on");
    let l = await noteLinks(fx.library);
    expect(l.entryOf.get(fx.N.record.id)).toBe(fx.B.record.id);
    expect(l.subjectOf.size).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));
    await screen.findByTestId("note-suggestion");
    l = await noteLinks(fx.library);
    expect(l.entryOf.size).toBe(0);
  });
});
