import { describe, it, expect } from "vitest";
import { inflateSync } from "node:zlib";
import { nodeEngines, tiffOf } from "./nodeEngines.js";
import { openDocument, getPageImage, ensurePages } from "../ingest/documents.js";
import { tiffInfo, tiffRgba } from "../ingest/tiff.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";

// TIFF scans (small fixes, 2026-12-18): read with UTIF; the file kept as the copy, its pages rendered to the cache.
const page = (width, height, [r, g, b]) => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255; }
  return { width, height, rgba };
};

describe("TIFF pages", () => {
  it("a two-page TIFF: two pages with their sizes and pixels", async () => {
    const tif = await tiffOf([page(6, 4, [200, 10, 10]), page(3, 5, [10, 10, 200])]);
    expect(await tiffInfo(tif)).toEqual([{ width: 6, height: 4 }, { width: 3, height: 5 }]);
    const p2 = await tiffRgba(tif, 1);
    expect([p2.width, p2.height, ...p2.rgba.slice(0, 4)]).toEqual([3, 5, 10, 10, 200, 255]);
    await expect(tiffRgba(tif, 2)).rejects.toThrow(/no page 3/);
    await expect(tiffInfo(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
  });

  it("openDocument: a .tif is a document of its pages; each page an image (PNG here, rendered in the browser) cached once", async () => {
    const engines = await nodeEngines();
    const tif = await tiffOf([page(6, 4, [200, 10, 10]), page(3, 5, [10, 10, 200])]);
    const doc = await openDocument({ fileName: "PH-FD-00006-209-1866(PR5)_0107.TIF", bytes: tif, engines });
    expect([doc.kind, doc.pageCount, await doc.pageInfo(1)]).toEqual(["image", 2, { width: 3, height: 5, rotation: 0 }]);
    const img = await doc.pageImage(0);
    expect([img.mimeType, img.width, img.height, ...img.bytes.slice(1, 4)]).toEqual(["image/png", 6, 4, 80, 78, 71]);
    // the first scanline, decompressed: filter byte 0 then red pixels
    const idat = Buffer.from(img.bytes).indexOf("IDAT");
    const len = Buffer.from(img.bytes).readUInt32BE(idat - 4);
    expect([...inflateSync(Buffer.from(img.bytes).subarray(idat + 4, idat + 4 + len)).subarray(0, 5)]).toEqual([0, 200, 10, 10, 255]);
    const library = createEvidenceLibrary(freshStorage());
    const copy = (await library.copies.registerFile(tif, { fileName: "scan.tif", storage: { mode: "blob", blobKey: "scan.tif" } })).copy;
    const pages = await ensurePages({ library, copy, doc });
    expect(pages.map((p) => [p.pageIndex, p.width, p.height])).toEqual([[0, 6, 4], [1, 3, 5]]);
    expect((await library.copies.get(copy.id)).pageCount).toBe(2);
    expect((await getPageImage({ library, page: pages[1], doc })).cached).toBe(false);
    expect((await getPageImage({ library, page: pages[1], doc })).cached).toBe(true);
  });

  it("a file that is not a readable TIFF says so", async () => {
    await expect(openDocument({ fileName: "x.tiff", bytes: new Uint8Array([73, 73, 42, 0, 0, 0, 0, 0]), engines: await nodeEngines() })).rejects.toThrow(/TIFF file could not be read .*convert it to PNG, JPEG or PDF/);
  });
});
