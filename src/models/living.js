/*
 * Who may still be alive (feature review, round 1, 2026-12-21): asked before a tree leaves the app. The researcher's
 * word (person.living "yes" | "no") comes first; then a death or burial; then the latest year the person can have been
 * born in, from their own dates and those of their descendants. When nothing is known they count as living: a wrong
 * "Living" in a file can be corrected, a published detail cannot be taken back. Pure.
 */
import { qualifiedYears } from "./factDate.js";
import { isAdoptive } from "./families.js";

export const LIVING_YEARS = 100;
const PARENT_AGE = 12;   // the youngest a parent can be, so a child's birth bounds the parent's
const DEATH_TYPES = new Set(["death", "death-note", "burial", "cremation"]);
const DEATH_LABEL = /^\s*(buried|burial|cremat|died|death of (him|her)self|death\b(?! of)|inmorm|deces)/i;
const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "");

const hasDeath = (p) => !!p.death && (p.death.year != null || !!String(p.death.place ?? "").trim() || !!p.death.citations?.length || !!p.death.sourceId || !!p.death.assertionIds?.length);
// "death-note" is also the marker of a relative's death on somebody's lane, so there the label decides
const isOwnDeath = (e) => { const t = String(e.type ?? "").toLowerCase(); return DEATH_TYPES.has(t) && (t !== "death-note" || DEATH_LABEL.test(plain(e.label))); };
const lastYear = (fact) => (fact?.year == null ? null : qualifiedYears(fact)?.[1] ?? fact.year);

/**
 * @returns {Map<string, { living: boolean, why: "set" | "death" | "birth" | "dates" | "relatives" | "unknown" }>}
 */
export function livingStatuses(people, { year = new Date().getFullYear() } = {}) {
  const kids = new Map();
  for (const c of people ?? []) for (const par of [c.fatherId, c.motherId]) if (par) { if (!kids.has(par)) kids.set(par, []); kids.get(par).push(c); }
  const memo = new Map();
  const min = (a, b) => (a == null ? b : b == null ? a : Math.min(a, b));
  // the latest year of birth, with what says so; `open` guards against a loop in the tree
  const bornBy = (p, open = new Set()) => {
    if (memo.has(p.id)) return memo.get(p.id);
    if (open.has(p.id)) return { year: null, why: "unknown" };
    open.add(p.id);
    let out = { year: lastYear(p.birth), why: "birth" };
    const take = (y, why) => { if (y != null && (out.year == null || y < out.year)) out = { year: y, why }; };
    let own = null;
    for (const e of p.events ?? []) own = min(own, lastYear(e));
    for (const r of p.periods ?? []) own = min(own, r.start ?? null);
    take(own, "dates");
    for (const c of kids.get(p.id) ?? []) { const y = bornBy(c, open).year; const role = c.fatherId === p.id ? "father" : "mother"; take(y == null ? null : isAdoptive(c, role) ? y : y - PARENT_AGE, "relatives"); }
    open.delete(p.id);
    if (out.year == null) out = { year: null, why: "unknown" };
    memo.set(p.id, out);
    return out;
  };
  const out = new Map();
  for (const p of people ?? []) {
    if (p.living === "yes" || p.living === "no") { out.set(p.id, { living: p.living === "yes", why: "set" }); continue; }
    if (hasDeath(p) || (p.events ?? []).some(isOwnDeath)) { out.set(p.id, { living: false, why: "death" }); continue; }
    const b = bornBy(p);
    out.set(p.id, { living: b.year == null || b.year > year - LIVING_YEARS, why: b.why });
  }
  return out;
}

export const livingPeople = (people, opts) => { const s = livingStatuses(people, opts); return (people ?? []).filter((p) => s.get(p.id).living); };
