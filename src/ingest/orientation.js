import { assessText, isPlausibleToken } from "./quality.js";

// Page orientation check (reviewer decision, 2026-12-15). A page scanned sideways or upside down is read by OCR as
// noise. When a page reads poorly, a small copy of it is read again turned by 90, 180 and 270 degrees, and the best
// turn is SUGGESTED (stored on the OCR run item); nothing is turned automatically. No extra download is needed.

export const CHECK_MAX_SIDE = 1000;
export const ROTATIONS = [90, 180, 270];

// A "word" is a plausible token of at least 3 letters: a page read sideways comes out as scattered single letters
// and marks, which pass as plausible tokens but are not words.
const WORD = /^\p{L}{3,}$/u;
const strip = (t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
function wordsOf(text) {
  const tokens = String(text ?? "").split(/\s+/).map(strip).filter(Boolean);
  return { tokens: tokens.length, words: tokens.filter((t) => WORD.test(t) && isPlausibleToken(t)).length };
}

/** How well a reading reads: its words, weighed by the engine's confidence (0-100) when it gives one. */
export function readingScore(text, confidence, quality = {}) {
  const a = assessText(text, quality);
  const { tokens, words } = wordsOf(text);
  const conf = typeof confidence === "number" ? Math.max(0.05, Math.min(1, confidence / 100)) : 1;
  return { ok: a.ok, words, tokens, score: words * conf };
}

/** Does this reading call for the check? (poor text, low confidence, or mostly fragments rather than words) */
export function readsPoorly(text, confidence, quality = {}) {
  const a = assessText(text, quality);
  const { tokens, words } = wordsOf(text);
  return !a.ok || (typeof confidence === "number" && confidence < 60) || (tokens > 0 && words / tokens < 0.4);
}

/**
 * Read `image` turned by 90, 180 and 270 degrees (at most CHECK_MAX_SIDE px) and compare with the reading as it is.
 * Returns { suggested: 90|180|270|null, preview, scores: { 0, 90, 180, 270 } }. A turn is suggested only when it
 * reads acceptably and has at least twice the words of the page as it is (and at least 5).
 */
export async function checkOrientation({ image, current, ocr, rotateImage, quality = {} }) {
  const base = readingScore(current.text, current.confidence, quality);
  const scores = { 0: Math.round(base.score * 10) / 10 };
  let best = null;
  for (const r of ROTATIONS) {
    const turned = await rotateImage(image, r, CHECK_MAX_SIDE);
    const res = await ocr.recognize({ bytes: turned.bytes, mimeType: turned.mimeType, width: turned.width, height: turned.height });
    const s = readingScore(res.text, res.confidence, quality);
    scores[r] = Math.round(s.score * 10) / 10;
    if (s.ok && s.words >= Math.max(2 * base.words, 5) && s.score > 2 * base.score && (!best || s.score > best.score)) best = { rotation: r, score: s.score, text: String(res.text ?? "") };
  }
  return { suggested: best?.rotation ?? null, preview: best ? best.text.replace(/\s+/g, " ").trim().slice(0, 200) : "", scores };
}
