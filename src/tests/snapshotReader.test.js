import { describe, it, expect } from "vitest";
import { searchLibrary } from "./searchHelpers.js";
import { recordsToReview, recordsOfPage, snapshotReader, markWithdrawn, toEvidence, writeRecords } from "../evidence/index.js";
import { gedcomEvidence } from "../conclusions/gedcomEvidence.js";
import { createProject } from "../models/project.js";
import { addLink, decideLink } from "../conclusions/personaLinks.js";
import { attachToProject } from "../conclusions/factEvidence.js";
import { DEATH } from "./searchHelpers.js";

// Large-library performance (2026-12-19): the lists that read the whole library read one snapshot. The view must
// answer exactly as the stores do (same rows, same order, same effective status), withdrawals and corrected boxes included.
const strip = (x) => JSON.parse(JSON.stringify(x));
// the library's own reads, without the snapshot (no searchIndex, so the functions read the stores one by one)
const storesOnly = (library) => { const { searchIndex, ...rest } = library; void searchIndex; return rest; };

async function fixture() {
  const s = await searchLibrary();
  const { library, pages, runs } = s;
  // a second death page read into a box, then the box corrected; one value confirmed, one rejected
  const box = await library.pages.addRegion({ pageId: pages.p1.page.id, parentRegionId: pages.p1.wholePageRegion.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 1" });
  const { written } = await writeRecords({ library, runId: runs.llm.id, regionId: box.id, records: toEvidence(DEATH), addAssertion: (i) => library.assertions.propose(i) });
  await library.pages.correctRegion(box.id, { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.45 } });
  const [a, b] = written[0].assertions;
  await library.assertions.confirmAssertion(a.id, { decidedBy: "me" });
  await library.assertions.rejectAssertion(b.id, { decidedBy: "me" });
  for (const x of s.record.assertions) await library.assertions.confirmAssertion(x.id, { decidedBy: "me" });
  return { ...s, box, second: written[0] };
}

describe("snapshotReader", () => {
  it("answers as the stores do", async () => {
    const { library, pages, box, second } = await fixture();
    const view = snapshotReader(await library.searchIndex.snapshot({ includeWithdrawn: true }));
    const pairs = [
      [(l) => l.copies.listCurrent(), "copies"],
      [(l) => l.pages.listPages(pages.p1.page.copyId), "pages"],
      [(l) => l.pages.listRegions(pages.p1.page.id), "regions"],
      [(l) => l.pages.currentRegion(box.id), "current region"],
      [(l) => l.records.recordsByRegion(box.id), "records by region"],
      [(l) => l.records.personasOf(second.record.id), "personas"],
      [(l) => l.assertions.listCurrentBySubject(second.record.id), "assertions of the record"],
      [(l) => l.assertions.get(second.assertions[1].id), "a rejected assertion"],
    ];
    for (const status of ["proposed", "confirmed", "rejected"]) pairs.push([(l) => l.assertions.listByStatus(status), `${status} assertions`]);
    for (const [read, what] of pairs) expect(strip(await read(view)), what).toEqual(strip(await read(library)));
    for (const { page } of [pages.p1, pages.p2]) expect(strip(await recordsOfPage(view, page.id))).toEqual(strip(await recordsOfPage(library, page.id)));
  });

  it("gives the same records to review and GEDCOM evidence, a withdrawn record left out", async () => {
    const { library, record, second } = await fixture();
    await markWithdrawn({ library, recordId: second.record.id, reason: "read twice" });
    expect(strip(await recordsToReview(library))).toEqual(strip(await recordsToReview(storesOnly(library))));
    let project = createProject("t", { people: [{ id: "p1", name: "Șfatu Loti", sex: "F", birth: {}, death: { year: 1866 }, events: [], periods: [], groups: [] }] });
    for (const persona of [record.personas[0], second.personas[0]]) {
      const r = addLink(project, { personId: "p1", personaId: persona.id });
      project = decideLink(r.project, r.link.id, "accepted", { decidedBy: "me" }).project;
    }
    const date = record.assertions.find((a) => a.property === "event.date");
    project = attachToProject(project, { personId: "p1", kind: "death", assertionId: date.id });
    const fast = await gedcomEvidence(library, project), slow = await gedcomEvidence(storesOnly(library), project);
    expect(strip(fast)).toEqual(strip(slow));
    expect(fast.linkedRecords.p1).toHaveLength(1);   // the withdrawn second reading is not exported
    expect(fast.factCitations["p1#death"]).toHaveLength(1);
  });

  it("is as fresh as its snapshot", async () => {
    const { library, second } = await fixture();
    const view = snapshotReader(await library.searchIndex.snapshot({ includeWithdrawn: true }));
    const id = second.assertions[2].id;
    await library.assertions.confirmAssertion(id, { decidedBy: "me" });
    expect((await view.assertions.get(id)).status).toBe("proposed");
    const again = snapshotReader(await library.searchIndex.snapshot({ includeWithdrawn: true }));
    expect((await again.assertions.get(id)).status).toBe("confirmed");
  });
});

describe("snapshotReader's withdrawal mark", () => {
  it("names the same property as withdrawal.js", async () => {
    const { WITHDRAWAL_PROPERTY } = await import("../evidence/withdrawal.js");
    const src = (await import("node:fs")).readFileSync((await import("node:path")).join(__dirname, "..", "evidence", "snapshotReader.js"), "utf8");
    expect(src).toContain(`const WITHDRAWAL_PROPERTY = "${WITHDRAWAL_PROPERTY}"`);
  });
});
