// Romanian Cyrillic (until about 1860) and the transitional alphabet (about 1830–1862) read as modern Romanian Latin.
// Text as written is never changed: this is used for the folded keys (search, matching, places, name variants) and
// for a grey "modern Latin reading" beside the text. Pure, no imports.
//
// A word in Cyrillic only is read by sound (р = r, с = s, х = h). In a word that also has Latin letters (the
// transitional alphabet, or a Latin word with a look-alike Cyrillic letter from OCR), Cyrillic letters that look like
// Latin ones are read as those (р = p, с = c, х = x); the period's own letters (ш, ц, ꙟ, ȣ, ѣ …) are read by sound:
// "Шtefan" → "Ștefan", "Ꙟnainte" → "Înainte".

/**
 * The letters, for the transliterator and the typing palette. latin: the usual reading; note: when it changes.
 * archaic: letters of the old Romanian alphabets that modern Cyrillic lacks.
 */
export const LETTERS = [
  // the period's own letters first (the ones a reader of modern Cyrillic does not know)
  { ch: "ꙟ", up: "Ꙟ", latin: "în", note: "îm before б, п", archaic: true },
  { ch: "ȣ", up: "Ȣ", latin: "u", archaic: true },
  { ch: "ꙋ", up: "Ꙋ", latin: "u", archaic: true },
  { ch: "ѣ", up: "Ѣ", latin: "ea", archaic: true },
  { ch: "ѫ", up: "Ѫ", latin: "î", archaic: true },
  { ch: "ѧ", up: "Ѧ", latin: "ia", archaic: true },
  { ch: "ꙗ", up: "Ꙗ", latin: "ia", archaic: true },
  { ch: "џ", up: "Џ", latin: "g", note: "ge, gi; gi before other letters", archaic: true },
  { ch: "ѳ", up: "Ѳ", latin: "t", archaic: true },
  { ch: "ѱ", up: "Ѱ", latin: "ps", archaic: true },
  { ch: "ѯ", up: "Ѯ", latin: "x", archaic: true },
  { ch: "ѡ", up: "Ѡ", latin: "o", archaic: true },
  { ch: "ѿ", up: "Ѿ", latin: "ot", archaic: true },
  { ch: "ѕ", up: "Ѕ", latin: "dz", archaic: true },
  { ch: "ѵ", up: "Ѵ", latin: "i", archaic: true },
  { ch: "і", up: "І", latin: "i", archaic: true },
  { ch: "ъ", up: "Ъ", latin: "ă", note: "silent at the end of a word" },
  { ch: "ь", up: "Ь", latin: "i", note: "silent at the end of a word" },
  { ch: "ы", up: "Ы", latin: "î" },
  // modern Cyrillic
  { ch: "а", up: "А", latin: "a" }, { ch: "б", up: "Б", latin: "b" }, { ch: "в", up: "В", latin: "v" },
  { ch: "г", up: "Г", latin: "g", note: "ghe, ghi before е, и" }, { ch: "д", up: "Д", latin: "d" }, { ch: "е", up: "Е", latin: "e" },
  { ch: "ж", up: "Ж", latin: "j" }, { ch: "з", up: "З", latin: "z" }, { ch: "и", up: "И", latin: "i" }, { ch: "й", up: "Й", latin: "i" },
  { ch: "к", up: "К", latin: "c", note: "che, chi before е, и" }, { ch: "л", up: "Л", latin: "l" }, { ch: "м", up: "М", latin: "m" },
  { ch: "н", up: "Н", latin: "n" }, { ch: "о", up: "О", latin: "o" }, { ch: "п", up: "П", latin: "p" }, { ch: "р", up: "Р", latin: "r" },
  { ch: "с", up: "С", latin: "s" }, { ch: "т", up: "Т", latin: "t" }, { ch: "у", up: "У", latin: "u" }, { ch: "ф", up: "Ф", latin: "f" },
  { ch: "х", up: "Х", latin: "h" }, { ch: "ц", up: "Ц", latin: "ț" }, { ch: "ч", up: "Ч", latin: "c", note: "ce, ci; ci before other letters" },
  { ch: "ш", up: "Ш", latin: "ș" }, { ch: "щ", up: "Щ", latin: "șt" }, { ch: "ю", up: "Ю", latin: "iu" }, { ch: "я", up: "Я", latin: "ia" },
];

const SOUND = Object.fromEntries(LETTERS.map((l) => [l.ch, l.latin]));
Object.assign(SOUND, { "є": "e", "ї": "i", "ѻ": "o", "ꙁ": "z", "э": "e", "ё": "io", "ј": "i" });
// look-alikes read as the Latin letter they look like, inside a word that also has Latin letters
const LOOKALIKE = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "і": "i", "ј": "j", "у": "y" };
const UPPER_LOOKALIKE = { "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P", "С": "C", "Т": "T", "Х": "X" };

const OLD = /[Ѐ-ԯꙀ-ꚟȢȣᲀ-ᲈ]/;
const LATIN = /[a-zA-ZÀ-ɏȘ-ț]/;
const FRONT = /^(e|i|ea)/;
const isCyr = (c) => OLD.test(c);

/** Does the text have Cyrillic or transitional-alphabet letters? */
export const hasOldScript = (text) => OLD.test(String(text ?? ""));

function wordToLatin(word) {
  const mixed = [...word].some((c) => LATIN.test(c) && !isCyr(c));
  const chars = [...word.normalize("NFD").replace(/[҃-҉]/g, "")];   // titlo and other abbreviation marks
  const lower = chars.map((c) => c.toLowerCase());
  // the first pass reads every letter on its own; the context rules then look at what follows
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i], l = lower[i];
    if (!isCyr(c)) { out.push(c); continue; }
    if (mixed && UPPER_LOOKALIKE[c]) { out.push(UPPER_LOOKALIKE[c]); continue; }
    if (mixed && LOOKALIKE[c]) { out.push(LOOKALIKE[c]); continue; }
    if (l === "о" && (lower[i + 1] === "у" || lower[i + 1] === "ꙋ")) { out.push(c !== l ? "U" : "u"); i++; continue; }   // оу = u
    out.push({ cyr: l, upper: c !== l });
  }
  const latinAt = (i) => { for (let j = i; j < out.length; j++) { const x = out[j]; if (typeof x === "string") return x.toLowerCase(); return SOUND[x.cyr] ?? ""; } return ""; };
  const isEnd = (i) => !out.slice(i + 1).some((x) => typeof x !== "string" || /\p{L}/u.test(x));
  const res = out.map((x, i) => {
    if (typeof x === "string") return x;
    const next = latinAt(i + 1);
    let v;
    switch (x.cyr) {
      case "г": v = FRONT.test(next) ? "gh" : "g"; break;
      case "к": v = FRONT.test(next) ? "ch" : "c"; break;
      case "ч": v = FRONT.test(next) ? "c" : "ci"; break;
      case "џ": v = FRONT.test(next) ? "g" : "gi"; break;
      case "ъ": v = isEnd(i) ? "" : "ă"; break;
      case "ь": v = isEnd(i) ? "" : "i"; break;
      case "ꙟ": { const n = out[i + 1]; v = n && typeof n !== "string" && (n.cyr === "б" || n.cyr === "п") ? "îm" : "în"; break; }
      default: v = SOUND[x.cyr] ?? x.cyr;
    }
    return x.upper ? v.charAt(0).toUpperCase() + v.slice(1) : v;
  }).join("");
  // a word written in capitals stays in capitals ("ІѠАНЪ" → "IOAN")
  const letters = chars.filter((c) => /\p{L}/u.test(c));
  const allCaps = letters.length > 1 && letters.every((c) => c === c.toUpperCase() && c !== c.toLowerCase());
  return (allCaps ? res.toUpperCase() : res).normalize("NFC");
}

/** Modern Romanian Latin reading of a text; text without Cyrillic letters is returned as it is. */
export function toLatin(text) {
  const s = String(text ?? "");
  if (!OLD.test(s)) return s;
  return s.replace(/[\p{L}\p{M}]+/gu, (w) => (OLD.test(w) ? wordToLatin(w) : w));
}
