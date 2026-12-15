// Doubtful words (reviewer decision, 2026-12-15): words the OCR engine was unsure of are tinted in Review text, in the
// transcription and in the researcher's reading for the words not changed yet. Pure helpers: they find the words of
// a text layer in a text and pick those under a confidence threshold. Nothing is stored.

export const DOUBTFUL = 0.6;       // the same level as a page that needs review
export const VERY_DOUBTFUL = 0.3;

/**
 * Find each word of `words` (in order) in `text`, from a cursor. A word not found within `window` characters of the
 * cursor is skipped and the cursor stays, so one changed word does not throw off the words after it.
 * Returns [{ start, end, word }].
 */
export function alignWords(text, words, { window = 40 } = {}) {
  const s = String(text ?? "");
  const out = [];
  let at = 0;
  for (const word of words ?? []) {
    const t = String(word?.text ?? "");
    if (!t) continue;
    const i = s.indexOf(t, at);
    if (i < 0 || i - at > window) continue;
    out.push({ start: i, end: i + t.length, word });
    at = i + t.length;
  }
  return out;
}

const tokensOf = (text) => [...String(text ?? "").matchAll(/\S+/g)].map((m) => ({ t: m[0], start: m.index, end: m.index + m[0].length }));

/**
 * Carry the words of a source text (a transcription) over to a text made from it (the researcher's reading), by a
 * token diff (longest common subsequence): tokens left unchanged keep their word, changed ones lose it, wherever the
 * edits are. Returns [{ start, end, word }] on `target`.
 */
export function mapWords(source, words, target) {
  const byStart = new Map(alignWords(source, words, { window: Infinity }).map((a) => [a.start, a.word]));
  const a = tokensOf(source), b = tokensOf(target);
  // trim the common head and tail, then LCS on what is left (a page is a few hundred tokens)
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo].t === b[lo].t) lo++;
  let ha = a.length, hb = b.length;
  while (ha > lo && hb > lo && a[ha - 1].t === b[hb - 1].t) { ha--; hb--; }
  const pairs = [];
  for (let i = 0; i < lo; i++) pairs.push([i, i]);
  const n = ha - lo, m = hb - lo;
  if (n && m && n * m <= 4e6) {
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[lo + i].t === b[lo + j].t ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[lo + i].t === b[lo + j].t) { pairs.push([lo + i, lo + j]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
    }
  }
  for (let k = 0; k < a.length - ha; k++) pairs.push([ha + k, hb + k]);
  const out = [];
  for (const [i, j] of pairs) {
    // the word that starts this source token (the token may carry punctuation the word does not, or the reverse)
    const word = byStart.get(a[i].start);
    if (word) out.push({ start: b[j].start, end: b[j].start + Math.min(b[j].t.length, word.text.length), word });
  }
  return out;
}

/**
 * Words under `threshold` confidence, as [{ start, end, confidence, level: "low"|"very-low", box }]. With `source`
 * (the text the words were read in, when `text` is a reading made from it), the words are carried over by a diff.
 * Spans that overlap an `exclude` range ({ start, end }, e.g. the researcher's corrections) are left out.
 */
export function doubtfulSpans(text, words, { threshold = DOUBTFUL, strong = VERY_DOUBTFUL, exclude = [], window, source = null } = {}) {
  const ex = (exclude ?? []).filter((r) => r && Number.isFinite(r.start) && Number.isFinite(r.end));
  return (source != null ? mapWords(source, words, text) : alignWords(text, words, { window }))
    .filter(({ word }) => typeof word.confidence === "number" && word.confidence < threshold)
    .filter(({ start, end }) => !ex.some((r) => start < r.end && r.start < end))
    .map(({ start, end, word }) => ({ start, end, confidence: word.confidence, level: word.confidence < strong ? "very-low" : "low", box: word.box ?? null }));
}
