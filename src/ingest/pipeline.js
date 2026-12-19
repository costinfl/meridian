import { normalizeText, boxFromPixels, unrotateBox, normalizedBox, doubtfulSpans, snapshotReader } from "../evidence/index.js";
import { checkOrientation, readsPoorly } from "./orientation.js";
import { assessText, DEFAULT_QUALITY } from "./quality.js";
import { ensurePages, getPageImage, loadCopyBytes, openDocument } from "./documents.js";
import { VERSIONS } from "./versions.js";

/*
 * Ingestion pipeline for one copy. Every step is a ProcessingRun with one item per page:
 *   1. router      decides per page: embedded text is good -> pdf-text; a DOCX -> docx-text; a source flagged
 *                  handwritten -> awaiting HTR (no OCR); otherwise -> OCR
 *   2. pdf-text / docx-text   text layers from the file's own text
 *   3. tesseract   OCR of the rendered page image
 * Text layers go on the page's whole-page region, with the processor's raw output stored. A page that already
 * has text is skipped unless `force` is set, so processing a copy twice adds nothing. A failed page fails only
 * its own item; the run ends `partial`. Cancelling (AbortSignal) stops between pages and ends the run `cancelled`.
 * Automated code: it only records what it read. Nothing here confirms or decides anything.
 */

export const CLASSIFICATIONS = ["embedded-text", "docx-text", "needs-ocr", "handwritten", "already-has-text"];
const TEXT_PROCESSOR = { "embedded-text": "pdf-text", "docx-text": "docx-text", "needs-ocr": "tesseract" };
const isHandwritten = (source) => String(source?.script ?? "").toLowerCase() === "handwritten";
const errText = (e) => String(e?.message ?? e).slice(0, 500);

/**
 * @param {object} a
 * @param {object} a.library       createEvidenceLibrary(storage)
 * @param {object} a.copy          the DigitalCopy
 * @param {object} a.doc           openDocument(...) for that copy
 * @param {object} [a.ocr]         { recognize({ bytes, mimeType, width, height }) -> { text, confidence, words, raw, rawMediaType }, languages, version, model }
 * @param {string[]} [a.pageIds]   only these pages (re-run of one page = a one-page batch)
 * @param {boolean} [a.force]      process pages that already have text
 * @param {string} [a.processor]   skip routing and use this text processor (for re-runs)
 * @param {(p: object) => void} [a.onProgress]   { stage, done, total, pageIndex }
 * @param {AbortSignal} [a.signal]
 * @param {Function} [a.rotateImage]   (image, rotation, maxSide?) -> turned image; reads pages turned by page.rotation
 *                                     and checks the orientation of pages that read poorly (without it: neither)
 */
export async function processCopy({ library, copy, doc, ocr, pageIds, force = false, processor, quality = {}, maxSide = 2000, onProgress, signal, rotateImage = null, checkOrientationOf = true }) {
  const source = copy.sourceId ? await library.sources.get(copy.sourceId) : null;
  let pages = await ensurePages({ library, copy, doc });
  if (pageIds) pages = pages.filter((p) => pageIds.includes(p.id));
  const total = pages.length;
  const summary = { copyId: copy.id, pages: [], runIds: [], cancelled: false };
  const cancelled = () => !!signal?.aborted;

  /* ---- 1. router ---- */
  const qualityOptions = { ...DEFAULT_QUALITY, ...quality };
  const router = await library.runs.startRun({ processor: "router", processorVersion: VERSIONS.router, parameters: { copyId: copy.id, quality: qualityOptions, force, forcedProcessor: processor ?? null } });
  summary.runIds.push(router.id);
  const plan = []; // { page, classification, processor, embedded }
  let routerFailed = 0, done = 0;
  for (const page of pages) {
    onProgress?.({ stage: "router", done, total, pageIndex: page.pageIndex });
    if (cancelled()) break;                 // checked after reporting, so a cancel from the callback takes effect at once
    done++;
    try {
      const existing = force ? null : await library.textLayers.current(page.wholePageRegionId);
      let classification, check = null, embedded = null;
      if (existing) classification = "already-has-text";
      else if (processor) { classification = Object.keys(TEXT_PROCESSOR).find((k) => TEXT_PROCESSOR[k] === processor); if (processor !== "tesseract") embedded = await doc.pageText(page.pageIndex); }
      else if (doc.kind === "docx") { classification = "docx-text"; embedded = await doc.pageText(page.pageIndex); }
      else if (isHandwritten(source)) classification = "handwritten";
      else {
        embedded = await doc.pageText(page.pageIndex);
        check = assessText(embedded?.text ?? "", qualityOptions);
        classification = check.ok ? "embedded-text" : "needs-ocr";
      }
      const next = TEXT_PROCESSOR[classification] ?? null;
      const status = classification === "handwritten" ? "awaiting-htr" : classification === "already-has-text" ? "skipped" : "succeeded";
      await library.runs.addItem({ runId: router.id, pageId: page.id, status, result: { classification, processor: next, quality: check } });
      plan.push({ page, classification, processor: next, embedded });
      summary.pages.push({ pageId: page.id, pageIndex: page.pageIndex, classification, processor: next, status: next ? "pending" : status, error: "" });
    } catch (e) {
      routerFailed++;
      await library.runs.addItem({ runId: router.id, pageId: page.id, status: "failed", error: errText(e) });
      summary.pages.push({ pageId: page.id, pageIndex: page.pageIndex, classification: null, processor: null, status: "failed", error: errText(e) });
    }
  }
  await library.runs.finishRun(router.id, cancelled() ? "cancelled" : routerFailed === 0 ? "succeeded" : routerFailed === pages.length ? "failed" : "partial");

  /* ---- 2 + 3. text processors: one run per processor ---- */
  const setPage = (pageId, patch) => Object.assign(summary.pages.find((p) => p.pageId === pageId), patch);
  for (const name of ["pdf-text", "docx-text", "tesseract"]) {
    const batch = plan.filter((p) => p.processor === name);
    if (!batch.length || cancelled()) continue;
    if (name === "tesseract" && !ocr) { for (const b of batch) setPage(b.page.id, { status: "failed", error: "OCR is not available" }); continue; }
    const run = await library.runs.startRun(name === "tesseract"
      ? { processor: name, processorVersion: ocr.version ?? VERSIONS.tesseractJs, modelId: ocr.model ?? VERSIONS.ronTraineddata, parameters: { languages: ocr.languages ?? ["ron"], maxSide, rotations: Object.fromEntries(batch.filter((b) => b.page.rotation).map((b) => [b.page.id, b.page.rotation])) }, schemaVersion: "tesseract-words-1" }
      : { processor: name, processorVersion: name === "pdf-text" ? VERSIONS.pdfjs : VERSIONS.mammoth, schemaVersion: `${name}-1` });
    summary.runIds.push(run.id);
    let failed = 0, n = 0, noBetterTurn = 0;   // the orientation check stops after 3 pages in a row with no better turn
    for (const { page, embedded } of batch) {
      onProgress?.({ stage: name, done: n, total: batch.length, pageIndex: page.pageIndex });
      if (cancelled()) break;
      n++;
      const item = await library.runs.addItem({ runId: run.id, pageId: page.id, status: "running" });
      let orientation = null;
      try {
        let layer, raw;
        if (name === "tesseract") {
          const image = await getPageImage({ library, page, doc, maxSide });
          if (!image) throw new Error("This page has no image to read");
          // a page turned by the researcher (page.rotation) is read turned; its word boxes go back onto the unrotated page (I4)
          const rotation = rotateImage ? page.rotation ?? 0 : 0;
          const read = rotation ? await rotateImage(image, rotation) : image;
          const res = await ocr.recognize({ bytes: read.bytes, mimeType: read.mimeType, width: read.width, height: read.height });
          const words = [];
          for (const w of res.words ?? []) {
            try {
              const box = boxFromPixels({ x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 }, read.width, read.height);
              const conf = typeof w.confidence === "number" ? Math.max(0, Math.min(1, w.confidence / 100)) : undefined;   // per-word confidence, 0-1
              words.push({ text: w.text, box: rotation ? normalizedBox(unrotateBox(box, rotation)) : box, ...(conf !== undefined ? { confidence: conf } : {}) });
            } catch { /* a degenerate box: keep the text, drop the box */ }
          }
          if (rotateImage && checkOrientationOf && !rotation && noBetterTurn < 3 && readsPoorly(res.text, res.confidence, qualityOptions)) {
            try {
              const o = await checkOrientation({ image, current: res, ocr, rotateImage, quality: qualityOptions });
              if (o.suggested) { orientation = o; noBetterTurn = 0; } else noBetterTurn++;
            } catch { /* the check is a courtesy: a failure leaves the reading as it is */ }
          }
          raw = await library.runs.addRawOutput({ data: res.raw ?? JSON.stringify(res), mediaType: res.rawMediaType ?? "application/json", schemaVersion: "tesseract-words-1" });
          const text = String(res.text ?? "").replace(/\s+$/, "");
          layer = { originalText: text, words, confidence: typeof res.confidence === "number" ? Math.min(1, Math.max(0, res.confidence / 100)) : null };
        } else {
          const got = embedded ?? (await doc.pageText(page.pageIndex));
          if (!got) throw new Error("This page has no embedded text");
          raw = await library.runs.addRawOutput({ data: JSON.stringify(got), mediaType: "application/json", schemaVersion: `${name}-1` });
          layer = { originalText: got.text, words: got.words ?? null, confidence: null };
        }
        await library.textLayers.add({ regionId: page.wholePageRegionId, runId: run.id, ...layer, normalizedText: normalizeText(layer.originalText), language: name === "tesseract" ? (ocr.languages ?? ["ron"]).join("+") : "" });
        await library.runs.updateItem(item.id, { status: "succeeded", rawOutputId: raw.id, unitsBilled: 0, ...(orientation ? { result: { orientation } } : {}) });
        setPage(page.id, { status: "succeeded", ...(orientation ? { orientation } : {}) });
      } catch (e) {
        failed++;
        await library.runs.updateItem(item.id, { status: "failed", error: errText(e) });
        setPage(page.id, { status: "failed", error: errText(e) });
      }
    }
    await library.runs.finishRun(run.id, cancelled() ? "cancelled" : failed === 0 ? "succeeded" : failed === batch.length ? "failed" : "partial");
  }
  if (cancelled()) { summary.cancelled = true; for (const p of summary.pages) if (p.status === "pending") p.status = "cancelled"; }
  onProgress?.({ stage: "done", done: total, total, pageIndex: null });
  return summary;
}

/** Runs with their items, newest first, for the status view. `copyId` limits to runs that touched that copy. */
export async function listRunsWithItems({ library, copyId = null, limit = 30 }) {
  const pageIds = copyId ? new Set((await library.pages.listPages(copyId)).map((p) => p.id)) : null;
  const out = [];
  for (const run of await library.runs.listRuns()) {
    const items = await library.runs.listItems(run.id);
    if (pageIds && !items.some((i) => pageIds.has(i.pageId))) continue;
    out.push({ run, items, failed: items.filter((i) => i.status === "failed").length });
    if (out.length >= limit) break;
  }
  return out;
}

/** What a failed item needs to be re-run as a one-page batch: { copyId, pageId, processor }. */
export async function rerunTargetOf({ library, itemId }) {
  const item = await library.runs.getItem(itemId);
  if (!item) throw new Error(`Run item not found: ${itemId}`);
  const run = await library.runs.getRun(item.runId);
  const page = await library.pages.getPage(item.pageId);
  return { copyId: page.copyId, pageId: page.id, processor: run.processor === "router" ? null : run.processor };
}

/**
 * Read one copy end to end: load its bytes (checking they still match the registered hash), open the document,
 * run the pipeline, close the document. `options` are passed to processCopy (pageIds, processor, force...).
 */
export async function ingestCopy({ library, storage, copyId, folderHandle, engines, ocr, onProgress, signal, ...options }) {
  const copy = await library.copies.get(copyId);
  if (!copy) throw new Error(`Copy not found: ${copyId}`);
  const bytes = await loadCopyBytes({ storage, copy, folderHandle });
  const doc = await openDocument({ fileName: copy.fileName, bytes, engines });
  try {
    return await processCopy({ library, copy, doc, ocr, onProgress, signal, rotateImage: engines?.rotateImage ?? null, ...options });
  } finally {
    await doc.close().catch(() => {});
  }
}

/** OCR text below this confidence (0-1) is flagged for review. */
export const REVIEW_CONFIDENCE = 0.6;

/**
 * Does a transcription look doubtful enough that a person should check it? Only OCR-like layers (with a
 * confidence) are judged: low confidence, or text that fails the same word check the router uses.
 */
export function needsReview(layer, { minConfidence = REVIEW_CONFIDENCE, quality = {} } = {}) {
  if (!layer || layer.confidence == null) return false;
  if (layer.confidence < minConfidence) return true;
  return !assessText(layer.originalText, { ...quality, minChars: 1 }).ok;
}

/**
 * Per copy: { pages, withText, needsReview, withReading }. `needsReview` counts pages whose current transcription
 * looks doubtful and that have no reading yet; `withReading` counts pages with a modern reading.
 */
export async function textStatusOf({ library: lib, copyIds }) {
  // read once (large-library performance, 2026-12-19): pages, text and runs from one snapshot, not several reads a page
  const library = lib.searchIndex && lib.runs?.everything
    ? snapshotReader(await lib.searchIndex.snapshot({ includeWithdrawn: true }), { runs: await lib.runs.everything(), rawOutput: (id) => lib.runs.getRawOutput(id) })
    : lib;
  const out = {};
  for (const id of copyIds) {
    const pages = await library.pages.listPages(id);
    let withText = 0, review = 0, withReading = 0, looksTurned = 0, firstTurnedPageId = null, doubtfulWords = 0, mostDoubtful = null;
    for (const p of pages) {
      const whole = await library.pages.wholePageRegion(p.id);
      if (!whole) continue;
      const layer = await library.textLayers.current(whole.id);
      const reading = await library.textLayers.current(whole.id, "reading");
      if (layer) withText++;
      if (reading) withReading++;
      else if (needsReview(layer)) review++;
      if (await orientationSuggestionOf({ library, page: p })) { looksTurned++; firstTurnedPageId ??= p.id; }
      const d = await doubtfulCountOf({ library, page: p, whole, layer, reading }).catch(() => null);
      if (d?.count) { doubtfulWords += d.count; if (!mostDoubtful || d.count > mostDoubtful.count) mostDoubtful = { pageId: p.id, count: d.count, tab: d.inReading ? "reading" : "transcription" }; }
    }
    out[id] = { pages: pages.length, withText, needsReview: review, withReading, looksTurned, firstTurnedPageId, doubtfulWords, mostDoubtful };
  }
  return out;
}

// processors whose items give a page its text (the router and AI extraction do not)
const TEXT_PROCESSORS = new Set(["tesseract", "pdf-text", "docx-text", "transkribus", "llm-reading"]);

/** The run item that gave a page its current text: the newest succeeded item of a text processor (with its run). */
async function latestTextItem(library, pageId) {
  const items = (await library.runs.itemsForPage(pageId)).filter((i) => i.status === "succeeded")
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  for (const item of items) {
    const run = await library.runs.getRun(item.runId);
    if (TEXT_PROCESSORS.has(run?.processor)) return { item, run };
  }
  return null;
}

/**
 * The orientation suggestion of a page: { suggested, preview, scores } when the page's latest reading (a succeeded
 * text run item) was OCR that read poorly and found a better turn, the page has not been turned since, and the
 * researcher has not set the suggestion aside (Not now). Else null.
 */
export async function orientationSuggestionOf({ library, page }) {
  if (!page || (page.rotation ?? 0) !== 0) return null;
  const latest = await latestTextItem(library, page.id);
  const o = latest?.run.processor === "tesseract" ? latest.item.result?.orientation : null;
  return o?.suggested && !o.setAside ? o : null;
}

/**
 * Not now (review answer a): remember that the researcher put this page's suggestion aside. Stored on the suggestion
 * (the OCR run item's result), a display preference, not evidence. A later OCR reading can suggest again.
 * Returns the updated item, or null when the page has no suggestion.
 */
export async function setAsideOrientation({ library, page }) {
  if (!(await orientationSuggestionOf({ library, page }))) return null;
  const { item } = await latestTextItem(library, page.id);
  return library.runs.updateItem(item.id, { result: { ...item.result, orientation: { ...item.result.orientation, setAside: true, setAsideAt: new Date().toISOString() } } });
}

/**
 * The words of a text layer with their OCR confidence (0-1): [{ text, box, confidence }], or null when the layer has
 * none (Transkribus, AI, PDF text). Layers stored before confidences were kept get them from the run's raw output
 * (read only; the layer is never rewritten, I1), paired with the layer's words in order by text.
 */
export async function wordConfidencesOf({ library, layer, pageId }) {
  const words = layer?.words ?? [];
  if (!words.length) return null;
  if (words.some((w) => typeof w.confidence === "number")) return words;
  const run = await library.runs.getRun(layer.runId);
  if (run?.processor !== "tesseract") return null;
  const item = (await library.runs.listItems(layer.runId)).find((i) => i.pageId === pageId && i.rawOutputId);
  if (!item) return null;
  let raw;
  try { raw = JSON.parse(new TextDecoder().decode((await library.runs.getRawOutput(item.rawOutputId)).bytes)); } catch { return null; }
  const rawWords = Array.isArray(raw?.words) ? raw.words : [];
  const out = [];
  let k = 0;
  for (const w of words) {
    while (k < rawWords.length && rawWords[k]?.text !== w.text) k++;   // skip raw words whose box was dropped
    if (k >= rawWords.length) { out.push({ ...w, confidence: null }); continue; }
    const c = rawWords[k++].confidence;
    out.push({ ...w, confidence: typeof c === "number" ? Math.max(0, Math.min(1, c / 100)) : null });
  }
  return out.some((w) => typeof w.confidence === "number") ? out : null;
}

/**
 * How many doubtful words a page has (review answer b): the words OCR was unsure of that are still in the text you
 * check, i.e. in the reading when there is one (unchanged words only, as Review text tints them), else in the current
 * transcription. Returns { count, inReading } (count 0 when the text has no word confidences).
 * `whole`, `layer` and `reading` may be passed when the caller has them already.
 */
export async function doubtfulCountOf({ library, page, whole, layer, reading }) {
  const region = whole ?? await library.pages.wholePageRegion(page.id);
  if (!region) return { count: 0, inReading: false };
  const transcription = layer !== undefined ? layer : await library.textLayers.current(region.id);
  const rd = reading !== undefined ? reading : await library.textLayers.current(region.id, "reading");
  if (rd) {
    const source = rd.startedFromLayerId ? await library.textLayers.get(rd.startedFromLayerId) : transcription;
    const conf = source ? await wordConfidencesOf({ library, layer: source, pageId: page.id }) : null;
    if (!conf) return { count: 0, inReading: true };
    return { count: doubtfulSpans(rd.originalText, conf, { source: source.originalText, exclude: (rd.annotations ?? []).filter((a) => !a.replacedBy) }).length, inReading: true };
  }
  const conf = transcription ? await wordConfidencesOf({ library, layer: transcription, pageId: page.id }) : null;
  return { count: conf ? doubtfulSpans(transcription.originalText, conf).length : 0, inReading: false };
}
