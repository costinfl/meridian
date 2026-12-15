import { describe, it, expect } from "vitest";
import { alignWords, mapWords, doubtfulSpans } from "../evidence/index.js";

const B = { x0: 0.1, y0: 0.1, x1: 0.2, y1: 0.2 };
const w = (text, confidence) => ({ text, box: B, confidence });

describe("doubtful words", () => {
  it("aligns words in order, with repeated words, punctuation, and words that are not there", () => {
    const text = "la la Ploiești, fiul lui Ion";
    const words = [w("la", 0.9), w("la", 0.2), w("Ploiești,", 0.5), w("XYZ", 0.1), w("fiul", 0.95), w("lui", 0.4), w("Ion", 0.9)];
    expect(alignWords(text, words).map((a) => [text.slice(a.start, a.end), a.word.confidence])).toEqual([["la", 0.9], ["la", 0.2], ["Ploiești,", 0.5], ["fiul", 0.95], ["lui", 0.4], ["Ion", 0.9]]);
    // a word found only far ahead is skipped, and the cursor stays
    const far = alignWords(`${"x ".repeat(40)}Ion Ion`, [w("Ion", 0.1), w("x", 0.2)]);
    expect(far).toHaveLength(1);
    expect(far[0].start).toBe(0);
  });

  it("picks the words under 60%, more strongly under 30%, with their boxes", () => {
    const text = "Ștefan Hariton născut";
    const spans = doubtfulSpans(text, [w("Ștefan", 0.95), w("Hariton", 0.42), w("născut", 0.12)]);
    expect(spans).toEqual([
      { start: 7, end: 14, confidence: 0.42, level: "low", box: B },
      { start: 15, end: 21, confidence: 0.12, level: "very-low", box: B },
    ]);
    expect(doubtfulSpans(text, [w("Hariton", null), { text: "născut", box: B }])).toEqual([]);   // no confidence, no tint
  });

  it("in a reading: corrected words lose their tint, the others keep theirs", () => {
    const words = [w("Anulu", 0.3), w("una", 0.9), w("Lati", 0.2), w("Catolică", 0.5)];
    const corrected = "Anulu una Șfatu Catolică";                    // Lati was corrected to Șfatu
    expect(doubtfulSpans(corrected, words).map((s) => corrected.slice(s.start, s.end))).toEqual(["Anulu", "Catolică"]);
    // a correction that kept the same text is excluded by its range
    const same = "Anulu una Lati Catolică";
    expect(doubtfulSpans(same, words, { exclude: [{ start: 10, end: 14 }] }).map((s) => same.slice(s.start, s.end))).toEqual(["Anulu", "Catolică"]);
  });

  it("carries the words over to a reading by a diff, so short repeated words do not lose their place", () => {
    const source = "a E , i a II n a la1850";
    const words = source.split(" ").map((t, i) => w(t, i === 4 ? 0.9 : 0.1));
    const reading = "CORECTAT E , i a II n a la 1850";                     // the first word corrected, the last split
    const spans = doubtfulSpans(reading, words, { source: reading === "" ? "" : source });
    expect(spans.map((s) => reading.slice(s.start, s.end))).toEqual(["E", ",", "i", "II", "n", "a"]);   // the confident "a" (0.9) is not tinted
    expect(mapWords(source, words, source)).toHaveLength(words.length);
    expect(mapWords(source, words, "")).toEqual([]);
    expect(mapWords("Ploiești, botezat", [w("Ploiești", 0.2), w("botezat", 0.3)], "în Ploiești, botezat").map((m) => m.start)).toEqual([3, 13]);
  });
});
