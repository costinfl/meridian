import { searchKey, normalizeText, toLatin } from "../evidence/index.js";

// Old Romanian spellings (reviewer's answer, 2026-12-15): a search word is also looked up in the other spelling of
// a few forms that changed over the 19th and 20th centuries, both ways:
//   - â / î inside a word (Câmpina ~ Cîmpina; Cyrillic ѫ and ы read as î). Folding drops the accents, so this
//     works from the word as typed: an â becomes i, an inner î becomes a; î at the start or end never changed;
//   - ea / ia (Vâlcea ~ Vîlcia, piatră ~ peatră);
//   - oie / oe (Ploiești ~ Ploești, voievod ~ voevod).
// Variants are folded keys (like searchKey), at most two rules deep and a handful per word.

const SWAPS = [[/ea/g, "ia"], [/ia/g, "ea"], [/oie/g, "oe"], [/oe/g, "oie"]];
const MAX = 8;

/** The query's words as typed (Latin, lower case, diacritics kept), with their folded keys. */
export function wordsAsTyped(q) {
  return normalizeText(toLatin(q)).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((raw) => ({ raw, key: searchKey(raw) })).filter((w) => w.key && !w.key.includes(" "));
}

/** Folded keys of the other spellings of one word as typed (never the word's own key). */
export function oldSpellings(raw) {
  const key = searchKey(raw);
  if (!key || /^\d+$/.test(key)) return [];
  const start = new Set([key]);
  const word = String(raw).toLowerCase();
  if (word.includes("â")) start.add(searchKey(word.replace(/â/g, "î")));
  if (/.î./.test(word)) start.add(searchKey(word.replace(/(?<=.)î(?=.)/g, "â")));
  let seen = new Set(start), layer = [...start];
  for (let depth = 0; depth < 2; depth++) {
    const next = [];
    for (const w of layer) for (const [re, to] of SWAPS) {
      const v = w.replace(re, to);
      if (v !== w && !seen.has(v)) { seen.add(v); next.push(v); }
    }
    layer = next;
  }
  seen.delete(key);
  return [...seen].slice(0, MAX);
}
