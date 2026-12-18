// TIFF pages (small fixes, 2026-12-18): browsers cannot show TIFF, and the Archives' scans are TIFF. The file is kept
// as it is (the copy, its hash); its pages are decoded here (UTIF, pure JS, loaded on first use) and rendered into the
// page cache like PDF pages. A TIFF may hold several pages (one image file directory each).

let utifPromise = null;
const utif = () => (utifPromise ??= import("utif2").then((m) => m.default ?? m));

const bufferOf = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
// the pages: image directories with a size (not thumbnails: subfile type 1 is a reduced image)
const pagesOf = (ifds) => ifds.filter((d) => d.t256?.[0] && d.t257?.[0] && !(d.t254 && (d.t254[0] & 1)));

/** The pages of a TIFF file: [{ width, height }]. Throws when the file cannot be read. */
export async function tiffInfo(bytes) {
  const U = await utif();
  const pages = pagesOf(U.decode(bufferOf(bytes)));
  if (!pages.length) throw new Error("The TIFF file has no image that can be read");
  return pages.map((d) => ({ width: d.t256[0], height: d.t257[0] }));
}

/** One page decoded: { rgba: Uint8Array (width × height × 4), width, height }. */
export async function tiffRgba(bytes, pageIndex = 0) {
  const U = await utif();
  const buf = bufferOf(bytes);
  const ifds = U.decode(buf);
  const page = pagesOf(ifds)[pageIndex];
  if (!page) throw new Error(`The TIFF file has no page ${pageIndex + 1}`);
  U.decodeImage(buf, page, ifds);
  return { rgba: new Uint8Array(U.toRGBA8(page)), width: page.width, height: page.height };
}
