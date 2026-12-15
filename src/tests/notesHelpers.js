import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, fuzzyDate, ANNOTATION_LABEL } from "../evidence/index.js";

/** A register page: two baptism entries (Ion above, Maria below) and a marriage stamp beside Ion's entry. */
export async function notePage() {
  const library = createEvidenceLibrary(freshStorage());
  const src = await library.sources.create({ title: "Registrul de botezuri", kind: "parish-register" });
  const copy = (await library.copies.registerFile(new TextEncoder().encode("p"), { sourceId: src.id, storage: { mode: "blob", blobKey: "p" } })).copy;
  const pg = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, label: "f. 12", width: 1000, height: 1400 });
  const whole = pg.wholePageRegion;
  const box = (b, label = "", kind = "block") => library.pages.addRegion({ pageId: pg.page.id, parentRegionId: whole.id, box: b, kind, label });
  const rA = await box({ x0: 0.05, y0: 0.1, x1: 0.6, y1: 0.3 }, "Entry 1");
  const rB = await box({ x0: 0.05, y0: 0.4, x1: 0.6, y1: 0.6 }, "Entry 2");
  const rN = await box({ x0: 0.62, y0: 0.12, x1: 0.95, y1: 0.25 }, `${ANNOTATION_LABEL} 1`, "other");
  const run = await library.runs.startRun({ processor: "manual" });
  const rec = (regionId, kind, year, personas) => library.records.createRecord({ kind, regionIds: [regionId], runId: run.id, event: fuzzyDate({ year }), personas });
  const A = await rec(rA.id, "baptism", 1850, [{ nameAsWritten: "Gheorghe Popa", role: "father", sex: "male" }, { nameAsWritten: "Ion Popa", role: "child", sex: "male" }, { nameAsWritten: "Vasile Dinu", role: "godparent", sex: "male" }]);
  const B = await rec(rB.id, "baptism", 1850, [{ nameAsWritten: "Maria Stan", role: "child", sex: "female" }]);
  const N = await rec(rN.id, "marriage", 1872, [{ nameAsWritten: "Ioan Popa", role: "subject", sex: "male" }, { nameAsWritten: "Ana Dinu", role: "bride", sex: "female" }, { nameAsWritten: "Pr. Ilie", role: "priest" }]);
  return { library, page: pg.page, A, B, N, regions: { rA, rB, rN } };
}
export const by = (r, name) => r.personas.find((p) => p.nameAsWritten === name);
