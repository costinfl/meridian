// Groups of records of one person not in the tree (Phase 9 close-out, reviewer's choice 2026-12-18). Pure.
// Before, any strong pair joined two groups (single linkage), so one good pair could chain two different people
// into one group. Now pairs are taken best first and two groups join only when every two of their personas are
// compatible; a pair of common names that agrees on a date alone does not group; each group says why it was formed.
import { datesCompatible } from "./blocking.js";
import { CLOSE_DATE } from "./score.js";

export const GROUP_FLOOR = 0.7;          // a compared pair inside a group must score at least this (or the threshold, if lower)
export const COMMON_NAMESAKES = 20;      // more namesakes of a similar age than this: a common name

/** Whether a pair is corroborated by more than a close date (relatives, shared associates, the same place, the same work). */
export function corroborationOf(signals = {}) {
  const relatives = (signals.relativesStrong ?? 0) >= 2 || (signals.relativesLinked ?? 0) >= 1 || (signals.relativesDated ?? 0) >= 1;
  const fan = (signals.fan ?? 0) >= 1;
  const place = (signals.place ?? 0) >= 0.8;
  const work = !!signals.detailRole && (signals.occupation ?? 0) >= 0.85;
  const date = (signals.date ?? 0) >= CLOSE_DATE;
  return { relatives, fan, place, work, date, beyondDate: relatives || fan || place || work };
}

const REASON_TEXT = {
  relatives: "the same relatives named",
  fan: "the same people around them",
  place: "the same parish or nearby",
  work: "the same work",
  date: "ages or dates agree",
};

/** Why a group was formed: [{ key, text, pairs }] most frequent first; e.g. "the same relatives named (2 pairs)". */
export function groupReasons(pairs) {
  const n = {};
  for (const e of pairs) {
    const c = corroborationOf(e.signals);
    for (const k of Object.keys(REASON_TEXT)) if (c[k]) n[k] = (n[k] ?? 0) + 1;
  }
  return Object.keys(REASON_TEXT).filter((k) => n[k]).sort((a, b) => n[b] - n[a])
    .map((k) => ({ key: k, text: REASON_TEXT[k], pairs: n[k] }));
}

/** The reasons as one line: "the same relatives named (2 pairs) · ages or dates agree". */
export const reasonsLine = (reasons = []) => reasons.map((r) => (r.pairs > 1 ? `${r.text} (${r.pairs} pairs)` : r.text)).join(" · ");

/**
 * @param {object} input
 *   compared: [{ a, b, score, veto, signals }] persona pairs compared (eligible for groups);
 *   personas: Map id -> profile; namesakesOf(personaId) (or personaPairs: blocked persona pairs to count them); threshold
 * @returns {{ groups: [{ personaIds, score, usesProposed, pairs, reasons }], counts: { strong, refused, commonName } }}
 */
export function groupPersonas({ compared = [], personas = new Map(), personaPairs = [], namesakesOf = null, threshold = 0.8 }) {
  const counts = { strong: 0, refused: 0, commonName: 0 };
  // namesakes: personas sharing a name block whose birth windows can meet (blocking.js namesakeCounter; else counted
  // from the blocked pairs given)
  const namesakes = new Map();
  if (!namesakesOf) for (const [a, b] of personaPairs) { namesakes.set(a, (namesakes.get(a) ?? 0) + 1); namesakes.set(b, (namesakes.get(b) ?? 0) + 1); }
  const many = (id) => (namesakesOf ? namesakesOf(id) : namesakes.get(id) ?? 0);
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const byKey = new Map(compared.map((e) => [key(e.a, e.b), e]));
  const floor = Math.min(GROUP_FLOOR, threshold);

  const strong = [];
  for (const e of compared) {
    if (e.veto || e.score < threshold) continue;
    const common = Math.min(many(e.a), many(e.b)) > COMMON_NAMESAKES;
    if (common && !corroborationOf(e.signals).beyondDate) { counts.commonName++; continue; }
    strong.push(e);
  }
  strong.sort((x, y) => y.score - x.score || (key(x.a, x.b) < key(y.a, y.b) ? -1 : 1));
  counts.strong = strong.length;

  // can these two personas be one person? (no veto, not of one record, same sex, dates compatible, a good score if compared)
  const compatible = (x, y) => {
    const p = personas.get(x), q = personas.get(y);
    if (!p || !q || p.recordId === q.recordId) return false;
    if (p.sex && q.sex && p.sex !== q.sex) return false;
    const e = byKey.get(key(x, y));
    if (e) return !e.veto && e.score >= floor;
    return datesCompatible(p.birth, q.birth);
  };
  const groupOf = new Map();     // personaId -> group { members: Set, pairs: [] }
  for (const e of strong) {
    let ga = groupOf.get(e.a), gb = groupOf.get(e.b);
    if (ga && ga === gb) { ga.pairs.push(e); continue; }
    const ma = ga ? [...ga.members] : [e.a], mb = gb ? [...gb.members] : [e.b];
    if (!ma.every((x) => mb.every((y) => compatible(x, y)))) { counts.refused++; continue; }
    const g = ga ?? gb ?? { members: new Set(), pairs: [] };
    for (const x of [...ma, ...mb]) { g.members.add(x); groupOf.set(x, g); }
    const other = ga && gb ? (g === ga ? gb : ga) : null;
    g.pairs.push(...(other ? other.pairs : []), e);
  }
  const groups = [...new Set(groupOf.values())].map((g) => ({
    personaIds: [...g.members].sort(),
    score: Math.round((g.pairs.reduce((s, p) => s + p.score, 0) / g.pairs.length) * 1000) / 1000,
    usesProposed: [...g.members].some((id) => personas.get(id)?.usesProposed),
    pairs: g.pairs.map(({ a, b, score, signals }) => ({ a, b, score, signals })),
    reasons: groupReasons(g.pairs),
  })).sort((x, y) => y.score - x.score || (x.personaIds[0] < y.personaIds[0] ? -1 : 1));
  return { groups, counts };
}
