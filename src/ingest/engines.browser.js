// Browser engines for ingestion. Every heavy library is imported lazily, on first use, so none of it is
// downloaded unless the researcher actually processes a document. All assets are served by this site
// (self-hosted): nothing is fetched from a CDN.
//  - pdf.js parses in its own worker thread (pdf.worker), so the timeline stays responsive;
//  - tesseract.js runs OCR in its own worker thread (see ocrEngine.browser.js).

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [lib, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    })();
  }
  return pdfjsPromise;
}

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  return c;
}

async function canvasBytes(canvas, mimeType, quality) {
  const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: mimeType, quality }) : await new Promise((res) => canvas.toBlob(res, mimeType, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

/** Render a pdf.js page UNROTATED (boxes are stored in unrotated page coordinates, invariant I4). */
async function renderPdfPage(page, scale) {
  const viewport = page.getViewport({ scale, rotation: 0 });
  const width = Math.max(1, Math.round(viewport.width)), height = Math.max(1, Math.round(viewport.height));
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return { bytes: await canvasBytes(canvas, "image/jpeg", 0.88), mimeType: "image/jpeg", width, height };
}

/**
 * A page image turned clockwise by `rotation` (90, 180, 270), at most `maxSide` px on its longer side: for reading a
 * page as the researcher turned it, and for the orientation check. Returns { bytes, mimeType, width, height }.
 */
async function rotateImage(image, rotation, maxSide = Infinity) {
  const bmp = await createImageBitmap(new Blob([image.bytes], { type: image.mimeType }));
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const quarter = rotation % 180 === 90;
  const canvas = makeCanvas(quarter ? h : w, quarter ? w : h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  bmp.close?.();
  return { bytes: await canvasBytes(canvas, "image/jpeg", 0.9), mimeType: "image/jpeg", width: canvas.width, height: canvas.height };
}

/** A TIFF page rendered (TIFF cannot be shown by browsers): at most `maxSide` px on its longer side, JPEG. */
async function tiffPage(bytes, pageIndex, maxSide = 2000) {
  const { tiffRgba } = await import("./tiff.js");
  const { rgba, width, height } = await tiffRgba(bytes, pageIndex);
  const full = makeCanvas(width, height);
  full.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0);
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(full, 0, 0, w, h);
  return { bytes: await canvasBytes(canvas, "image/jpeg", 0.9), mimeType: "image/jpeg", width: w, height: h };
}

export function browserEngines() {
  return {
    openPdf: async (bytes) => (await loadPdfjs()).getDocument({ data: bytes.slice() }).promise,
    renderPdfPage,
    rotateImage,
    tiffInfo: async (bytes) => (await import("./tiff.js")).tiffInfo(bytes),
    tiffPage,
    docxText: async (bytes) => {
      const mod = await import("mammoth/mammoth.browser.js");
      const mammoth = mod.default ?? mod;
      return (await mammoth.extractRawText({ arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })).value;
    },
    imageSize: async (bytes, mimeType) => {
      try {
        const bmp = await createImageBitmap(new Blob([bytes], { type: mimeType }));
        const size = { width: bmp.width, height: bmp.height };
        bmp.close?.();
        return size;
      } catch {
        throw new Error(mimeType === "image/tiff" ? "This browser cannot display TIFF images; convert the file to PNG, JPEG or PDF" : "The image could not be read");
      }
    },
  };
}
