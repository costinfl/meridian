// Romanian-aware text normalisation (Layer 2 normalised text, Layer 3 name keys, search keys).
//  - normalizeText: canonical form for storage. NFC, cedilla -> comma-below (ş->ș, ţ->ț), whitespace
//    collapsed. Case and diacritics are kept.
//  - searchKey: matching form. Romanian Cyrillic and the transitional alphabet read as Latin first
//    (transliterate.js), then as above, accents removed, lower case, punctuation -> space.
//    "Ştefan", "Ștefan", "ŞTEFAN", "Stefan" and "Щефан" all give "stefan".
//  - dmCodesOfName: Daitch-Mokotoff codes of every token of a name (computed on the searchKey).
import { daitchMokotoff } from "./daitchMokotoff.js";
import { toLatin } from "./transliterate.js";

const CEDILLA_TO_COMMA = { "ş": "ș", "Ş": "Ș", "ţ": "ț", "Ţ": "Ț" };

export function normalizeText(text) {
  return String(text ?? "")
    .normalize("NFC")
    .replace(/[şŞţŢ]/g, (c) => CEDILLA_TO_COMMA[c])
    .replace(/\s+/g, " ")
    .trim();
}

// the keys of short texts already folded (large-library performance, 2026-12-19): names repeat thousands of times in a
// library; a pure function, so remembering is safe. Bounded: emptied when full. Long texts (page text) are not kept.
const KEPT = 20000, SHORT = 80;
const keys = new Map();
export function searchKey(text) {
  const s = String(text ?? "");
  if (s.length > SHORT) return fold(s);
  let k = keys.get(s);
  if (k === undefined) { if (keys.size >= KEPT) keys.clear(); k = fold(s); keys.set(s, k); }
  return k;
}
function fold(text) {
  return normalizeText(toLatin(text))
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Tokens (>= 2 letters) of a name as written, folded to their search keys. */
export function nameTokens(name) {
  return searchKey(name).split(" ").filter((t) => t.length >= 2);
}

/** Daitch-Mokotoff codes of every token of `name`, de-duplicated. */
export function dmCodesOfName(name) {
  const out = new Set();
  for (const t of nameTokens(name)) for (const c of daitchMokotoff(t)) out.add(c);
  return [...out].sort();
}

/**
 * Edit distance between two folded names (Levenshtein), stopping early once it is above `max` (returns max + 1).
 * Shared by Matches' learned pairs (conclusions) and the suggested pairs (resolve).
 */
export function editDistance(x, y, max = Infinity) {
  if (Math.abs(x.length - y.length) > max) return max + 1;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= y.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); low = Math.min(low, cur[j]); }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[y.length];
}
