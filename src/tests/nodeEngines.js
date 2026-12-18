// Test engines: the real libraries in their Node builds (pdf.js legacy build, mammoth). No rendering in Node.
export async function nodeEngines() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const mammoth = (await import("mammoth")).default;
  return {
    openPdf: (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise,
    docxText: async (bytes) => (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value,
    tiffInfo: async (bytes) => (await import("../ingest/tiff.js")).tiffInfo(bytes),
    // a TIFF page as PNG (no canvas in Node: a minimal encoder)
    tiffPage: async (bytes, i) => { const { tiffRgba } = await import("../ingest/tiff.js"); const { rgba, width, height } = await tiffRgba(bytes, i); return { bytes: pngOf(rgba, width, height), mimeType: "image/png", width, height }; },
    imageSize: async (bytes) => {            // PNG only: width and height are in the IHDR chunk
      const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: v.getUint32(16), height: v.getUint32(20) };
    },
  };
}

import { deflateSync } from "node:zlib";
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, "ascii"); Buffer.from(data).copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
/** RGBA pixels as a PNG file (tests only). */
export function pngOf(rgba, width, height) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgba.subarray(y * width * 4, (y + 1) * width * 4)).copy(raw, y * (width * 4 + 1) + 1);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

/** A TIFF file of several RGBA pages [{ width, height, rgba }] (tests only), uncompressed, as UTIF writes them. */
export async function tiffOf(pages) {
  const U = (await import("utif2")).default;
  let at = 4096;
  const ifds = pages.map(({ width: w, height: h }) => { const ifd = { t256: [w], t257: [h], t258: [8, 8, 8, 8], t259: [1], t262: [2], t273: [at], t277: [4], t278: [h], t279: [w * h * 4], t284: [1], t338: [1] }; at += w * h * 4; return ifd; });
  const head = new Uint8Array(U.encode(ifds));
  const out = new Uint8Array(at);
  out.set(head, 0);
  let o = 4096;
  for (const p of pages) { out.set(p.rgba, o); o += p.rgba.length; }
  return out;
}
