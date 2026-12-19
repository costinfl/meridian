import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { searchLibrary } from "./searchHelpers.js";
import { fakeEmbedder } from "./semanticHelpers.js";
import SearchSection, { MEANING_SETTING } from "../components/evidence/SearchSection.jsx";
import { createSearchClient } from "../workers/searchClient.js";

afterEach(() => cleanup());
beforeEach(() => {
  globalThis.URL.createObjectURL = vi.fn(() => "blob:page");
  globalThis.URL.revokeObjectURL = vi.fn();
});

const project = { sources: [], people: [{ id: "i1", name: "Ion Popa", events: [{ id: "e1", year: 1866, label: "Death", note: "cholera took him" }] }] };

async function setup() {
  const fx = await searchLibrary();
  const p3 = await fx.library.pages.addPage({ copyId: fx.copies.c1.id, pageIndex: 1, label: "f. 24", width: 1000, height: 1400 });
  await fx.library.textLayers.add({ regionId: p3.wholePageRegion.id, runId: fx.runs.ocr.id, originalText: "Ion Popa a murit de holeră", confidence: 0.9 });
  const loadEmbedder = vi.fn(async ({ onProgress }) => { onProgress?.({ loaded: 50e6, total: 330e6 }); return fakeEmbedder(); });
  const client = createSearchClient({ library: fx.library, useWorker: false, loadEmbedder });
  return { ...fx, p3, loadEmbedder, client };
}
const search = (q) => { fireEvent.change(screen.getByLabelText("Search for"), { target: { value: q } }); fireEvent.click(screen.getByRole("button", { name: "Search" })); };

describe("Search by meaning in Search (semantic search)", () => {
  it("downloads nothing until asked; says how big and from where; then shows hits by meaning after the word hits, which open", async () => {
    const fx = await setup();
    const onOpen = vi.fn(), onOpenNote = vi.fn();
    render(<SearchSection library={fx.library} storage={fx.storage} project={project} client={fx.client} onOpen={onOpen} onOpenNote={onOpenNote} />);
    await waitFor(() => expect(screen.getByTestId("index-status").textContent).toMatch(/regions indexed/));
    search("died of cholera");
    await waitFor(() => expect(within(screen.getByTestId("search-results")).getByRole("status").textContent).toBe("Nothing found."));
    expect(screen.queryByTestId("meaning-results")).toBeNull();
    expect(fx.loadEmbedder).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Search by meaning…" }));
    const dialog = screen.getByRole("dialog", { name: "Search by meaning" });
    expect(dialog.textContent).toMatch(/about 330 MB from huggingface\.co/);
    expect(dialog.textContent).toMatch(/never leave this browser/);
    expect(fx.loadEmbedder).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Download and turn on" }));
    await waitFor(() => expect(screen.getByTestId("meaning-status").textContent).toMatch(/^Search by meaning on · \d+ passages$/));
    expect(fx.loadEmbedder).toHaveBeenCalledTimes(1);
    expect(await fx.storage.getSetting(MEANING_SETTING)).toEqual({ on: true });

    search("died of cholera");
    const results = await screen.findByTestId("meaning-results");
    expect(within(screen.getByTestId("search-results")).getByRole("status").textContent).toBe("No word matches.");
    const hits = within(results).getAllByTestId("meaning-hit");
    expect(hits.map((h) => h.textContent).join("\n")).toMatch(/a murit de holeră/);
    expect(hits[0].textContent).toMatch(/similar in meaning/);
    const note = hits.find((h) => /Ion Popa · Death · event note · 1866/.test(h.textContent));
    fireEvent.click(note);
    expect(onOpenNote).toHaveBeenCalledWith({ kind: "event", personId: "i1", itemId: "e1" });
    fireEvent.click(hits.find((h) => /holeră/.test(h.textContent)));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ regionId: fx.p3.wholePageRegion.id, pageId: fx.p3.page.id }));

    // the toggle: by words only
    fireEvent.click(screen.getByLabelText("by meaning"));
    search("died of cholera");
    await waitFor(() => expect(within(screen.getByTestId("search-results")).getByRole("status").textContent).toBe("Nothing found."));
    expect(screen.queryByTestId("meaning-results")).toBeNull();
  });

  it("stays on in this browser (prepared on open, the model not downloaded again by the page); Forget the model turns it off and clears the vectors", async () => {
    const fx = await setup();
    await fx.storage.putSetting(MEANING_SETTING, { on: true });
    render(<SearchSection library={fx.library} storage={fx.storage} project={project} client={fx.client} />);
    await waitFor(() => expect(screen.getByTestId("meaning-status").textContent).toMatch(/^Search by meaning on/));
    expect(await fx.library.embeddings.count()).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Forget the model" }));
    await screen.findByRole("button", { name: "Search by meaning…" });
    expect(await fx.library.embeddings.count()).toBe(0);
    expect(await fx.storage.getSetting(MEANING_SETTING)).toEqual({ on: false });
  });

  it("Turn off keeps the vectors and stops searching by meaning", async () => {
    const fx = await setup();
    render(<SearchSection library={fx.library} storage={fx.storage} project={project} client={fx.client} />);
    fireEvent.click(await screen.findByRole("button", { name: "Search by meaning…" }));
    fireEvent.click(screen.getByRole("button", { name: "Download and turn on" }));
    await waitFor(() => expect(screen.getByTestId("meaning-status").textContent).toMatch(/^Search by meaning on/));
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await screen.findByRole("button", { name: "Search by meaning…" });
    expect(screen.queryByLabelText("by meaning")).toBeNull();
    expect(await fx.library.embeddings.count()).toBeGreaterThan(0);
    expect(await fx.storage.getSetting(MEANING_SETTING)).toEqual({ on: false });
  });
});
