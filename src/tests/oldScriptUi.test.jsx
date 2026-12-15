import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import OldLetters from "../components/evidence/OldLetters.jsx";
import LatinHint from "../components/evidence/LatinHint.jsx";
import { resolveFixture } from "./resolveHelpers.js";
import { runMatching } from "../workers/resolveClient.js";
import { waitingMatches } from "../conclusions/matching.js";
import { currentLinks } from "../conclusions/personaLinks.js";
import { createProject } from "../models/project.js";
import { fuzzyDate } from "../evidence/index.js";

afterEach(() => cleanup());
beforeEach(() => { globalThis.URL.createObjectURL = vi.fn(() => "blob:x"); globalThis.URL.revokeObjectURL = vi.fn(); });

function Field() {
  const [v, setV] = useState("");
  return <><input aria-label="Name" value={v} onChange={(e) => setV(e.target.value)} /><OldLetters /><output data-testid="v">{v}</output><LatinHint text={v} /></>;
}

describe("Old Romanian alphabets in the interface", () => {
  it("the palette types a letter at the cursor of the last text box (Shift: capital); each letter shows its reading", async () => {
    render(<Field />);
    const input = screen.getByLabelText("Name");
    fireEvent.click(screen.getByRole("button", { name: "Old Romanian letters" }));
    fireEvent.click(screen.getByRole("button", { name: "ꙟ, reads în" }));
    expect(within(screen.getByTestId("old-letters")).getByRole("status").textContent).toMatch(/Click in a text box first/);
    input.focus();
    fireEvent.change(input, { target: { value: "Ioan" } });
    input.setSelectionRange(4, 4);
    fireEvent.click(screen.getByRole("button", { name: "ъ, reads ă" }));
    expect(screen.getByTestId("v").textContent).toBe("Ioanъ");
    input.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "ш, reads ș" }), { shiftKey: true });
    expect(screen.getByTestId("v").textContent).toBe("ШIoanъ");
    // the grey Latin reading follows what is typed
    expect(screen.getByTestId("latin-hint").textContent).toBe(" (ȘIoan)");
    expect(screen.getByRole("button", { name: "ꙟ, reads în" }).getAttribute("title")).toMatch(/îm before б, п/);
  });

  it("no hint for Latin text", () => {
    render(<LatinHint text="Ion Popescu" />);
    expect(screen.queryByTestId("latin-hint")).toBeNull();
  });

  it("Matches proposes a person of the tree for a record written in Cyrillic", async () => {
    const fx = await resolveFixture();
    const run = await fx.library.runs.startRun({ processor: "manual" });
    const src = await fx.library.sources.create({ title: "Condica morților", kind: "parish-register" });
    const copy = (await fx.library.copies.registerFile(new TextEncoder().encode("c"), { sourceId: src.id, storage: { mode: "blob", blobKey: "c" } })).copy;
    const pg = await fx.library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: 10, height: 10 });
    const { personas } = await fx.library.records.createRecord({ kind: "death", regionIds: [pg.wholePageRegion.id], runId: run.id, event: fuzzyDate({ year: 1891, month: 2, day: 3, calendar: "julian" }),
      personas: [{ nameAsWritten: "Іѡанъ Харітон", role: "deceased", sex: "male", statedAge: { value: 40, unit: "years", asWritten: "40 ани" } }] });
    const project = { ...createProject("T"), people: fx.people, families: fx.families };
    const p = (await runMatching({ library: fx.library, project })).apply(project).project;
    const forHim = waitingMatches(currentLinks(p)).filter((l) => l.personaId === personas[0].id).map((l) => l.personId);
    expect(forHim).toContain("t3");                                       // Ion Hariton, born 1850
  });
});
