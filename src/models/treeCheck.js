/*
 * Check the tree (feature review, round 1, 2026-12-22): dates that cannot be right ("impossible") and dates worth a
 * second look ("unlikely"). Nothing is changed or blocked: a finding points at the facts, and the researcher corrects
 * one or says "It is right", kept in project.treeChecked by the finding's id. The id holds the dates it rests on, so
 * a changed date is checked again.
 *
 * An adoptive parent's age says nothing about a birth, so only the order of the births is checked for them.
 *
 * Dates are compared as real days, so Julian and Gregorian mix correctly. A date covers a range (a year alone, the
 * whole year in either calendar; about, ±5 years; before and after are open); a finding is made only when no day in
 * the ranges would fit. Pure.
 */
import { daysInMonth, toJdn } from "../evidence/domain/fuzzyDate.js";
import { factDateOf, formatFactDate, qualifierOf, rangeEnd } from "./factDate.js";
import { displayName } from "./project.js";
import { parentLinks } from "./families.js";

export const LIMITS = { parentMin: 12, parentLow: 15, motherHigh: 50, fatherHigh: 75, marriageLow: 15, lifeHigh: 105, fatherDeadDays: 305, burialDays: 30, twinDays: 2, siblingDays: 243 };

const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "");
const YEAR = 365.25;
// whole years: `years` lets two dates without a month be compared as years (the calendar matters only beside a day)
const yearSpan = (a, b) => Object.assign([toJdn(a, 1, 1, "gregorian"), toJdn(b, 12, 31, b < 1930 ? "julian" : "gregorian")], { years: [a, b] });

/** [first day, last day] a fact's date can mean, as Julian Day Numbers (an open side is ±Infinity); null undated. */
export function daySpan(fact) {
  const f = factDateOf(fact);
  if (f.year == null || f.year < 1 || f.year > 9999) return null;
  const q = qualifierOf(fact);
  if (q?.qualifier === "between") return yearSpan(f.year, q.yearTo);
  if (q && q.qualifier !== "before" && q.qualifier !== "after") return yearSpan(Math.max(1, f.year - 5), f.year + 5);
  const own = f.month == null ? yearSpan(f.year, f.year)
    : [toJdn(f.year, f.month, f.day ?? 1, f.calendar), toJdn(f.year, f.month, f.day ?? daysInMonth(f.year, f.month, f.calendar), f.calendar)];
  const open = (span, years) => (own.years ? Object.assign(span, { years }) : span);
  if (q?.qualifier === "before") return open([-Infinity, own[1]], [-Infinity, f.year]);
  if (q?.qualifier === "after") return open([own[0], Infinity], [f.year, Infinity]);
  return own;
}

// every day of a is before every day of b
const before = (a, b) => !!a && !!b && (a.years && b.years ? a.years[1] < b.years[0] : a[1] < b[0]);
const under = (from, to, years) => !!from && !!to && to[1] - from[0] < years * YEAR - 1;       // certainly younger
const over = (from, to, years) => !!from && !!to && to[0] - from[1] > (years + 1) * YEAR + 1;  // certainly past that age

// what an event is about: some mark another person's life on this one's lane, or happen after a death by nature
const BAPTISM = /^\s*(baptis|baptiz|christen|botez)\w*(?!\s+of\b)\b/i;
const BURIAL = /^\s*(buried|burial|cremat|funeral|inmorm|ingrop)\w*(?!\s+of\b)\b/i;
const OTHERS = /\b(son|daughter|child|children|wife|husband|widow|widower|brother|sister|father|mother|parents?|grand\w+|uncle|aunt|nephew|niece|cousin|fiul|fiica|sotia|sotul|fratele|sora|tatal|mama)\b/i;
const POSTHUMOUS = /\b(will|testament|probate|estate|succes\w*|inherit\w*|mosten\w*|funeral|memorial|parastas|posthum\w*|postum\w*|grave|tomb|monument|obituary|necrolog|commemorat\w*)\b/i;
const kindOf = (e) => {
  const label = plain(e.label);
  if (e.type === "media") return "other";
  if (e.type === "birth") return BAPTISM.test(label) ? "baptism" : "other";
  if (BURIAL.test(label)) return "burial";
  if (e.type === "death-note") return "other";
  if (!e.familyId && OTHERS.test(label)) return "other";
  return e.type === "marriage" || e.type === "divorce" ? "couple" : "life";
};

/**
 * @param {{ people: object[] }} project
 * @returns {{ id, level: "impossible"|"unlikely", check: string, personId: string, text: string,
 *   facts: { personId, kind, itemId, label }[], family: boolean, parent: "father"|"mother"|null }[]}  impossible first, in the order of the people
 */
export function treeFindings(project, { today = new Date() } = {}) {
  const people = project?.people ?? [], byId = new Map(people.map((p) => [p.id, p])), out = [];
  const now = toJdn(today.getFullYear(), today.getMonth() + 1, today.getDate(), "gregorian");
  const when = (f) => formatFactDate(f, { both: false });
  const own = (p, kind, fact, label) => ({ personId: p.id, kind, itemId: fact.id ?? null, label, date: when(fact), span: daySpan(fact) });
  const add = (level, check, p, text, facts, family = false, parent = null) => out.push({
    id: [check, p.id, ...facts.flatMap((f) => [f.personId, f.itemId ?? f.kind, f.date])].join("|"), level, check, personId: p.id, text,
    facts: facts.map(({ personId, kind, itemId, label }) => ({ personId, kind, itemId, label })), family, parent,
  });

  const facts = new Map(people.map((p) => {
    const events = (p.events ?? []).filter((e) => e.year != null).map((e) => ({ ...own(p, "event", e, e.label || "Event"), is: kindOf(e) }));
    return [p.id, { birth: p.birth?.year != null ? own(p, "birth", p.birth, "Birth") : null, death: p.death?.year != null ? own(p, "death", p.death, "Death") : null, events }];
  }));
  const L = LIMITS;

  for (const p of people) {
    const name = displayName(p) || "Unnamed", { birth, death, events } = facts.get(p.id);
    const burials = events.filter((e) => e.is === "burial"), end = death ?? burials[0] ?? null;
    if (birth && death && before(death.span, birth.span)) add("impossible", "death-before-birth", p, `${name}: died ${death.date}, before the birth (${birth.date})`, [birth, death]);
    if (birth && end && over(birth.span, end.span, L.lifeHigh)) add("unlikely", "long-life", p, `${name}: lived over ${L.lifeHigh} years (${birth.date} to ${end.date})`, [birth, end]);
    for (const b of burials) {
      if (birth && before(b.span, birth.span)) add("impossible", "burial-before-birth", p, `${name}: buried ${b.date}, before the birth (${birth.date})`, [birth, b]);
      if (death && before(b.span, death.span)) add("impossible", "burial-before-death", p, `${name}: buried ${b.date}, before the death (${death.date})`, [death, b]);
      else if (death && b.span && death.span && b.span[0] - death.span[1] > L.burialDays) add("unlikely", "late-burial", p, `${name}: buried ${b.date}, over ${L.burialDays} days after the death (${death.date})`, [death, b]);
    }
    for (const e of events) {
      if (e.is === "other" || e.is === "burial") continue;
      const said = `“${e.label}” ${e.date}`;
      if (birth && before(e.span, birth.span)) { add("impossible", e.is === "baptism" ? "baptism-before-birth" : "event-before-birth", p, `${name}: ${said} is before the birth (${birth.date})`, [birth, e]); continue; }
      if (e.is === "baptism") continue;
      if (e.is === "couple") {
        if (end && before(end.span, e.span)) add("impossible", "couple-after-death", p, `${name}: ${said} is after the death (${end.date})`, [end, e]);
        else if (birth && under(birth.span, e.span, L.marriageLow)) add("unlikely", "young-marriage", p, `${name}: under ${L.marriageLow} at “${e.label}” ${e.date} (born ${birth.date})`, [birth, e]);
      } else if (end && before(end.span, e.span) && !POSTHUMOUS.test(plain(e.label))) add("unlikely", "event-after-death", p, `${name}: ${said} is after the death (${end.date})`, [end, e]);
    }
    const roles = (p.periods ?? []).map((r) => ({ from: rangeEnd(r, "start"), to: rangeEnd(r, "end"), r }));
    for (const { from, to, r } of roles) {
      const a = daySpan(from), b = daySpan(to), label = r.label || "Role";
      const role = { ...own(p, "period", { id: r.id }, label), date: `${when(from)}-${when(to)}` }, said = `“${label}”`;
      if (birth && before(a, birth.span)) add("impossible", "role-before-birth", p, `${name}: ${said} starts in ${when(from)}, before the birth (${birth.date})`, [birth, role]);
      else if (end && before(end.span, a)) add("unlikely", "role-after-death", p, `${name}: ${said} starts in ${when(from)}, after the death (${end.date})`, [end, role]);
      else if (end && before(end.span, b)) add("unlikely", "role-after-death", p, `${name}: ${said} goes on to ${when(to)}, after the death (${end.date})`, [end, role]);
      if ((a && a[0] > now) || (b && b[0] > now)) add("impossible", "future", p, `${name}: ${said} (${when(from)} to ${when(to)}) is in the future`, [role]);
    }
    for (const f of [birth, death, ...events]) if (f?.span && f.span[0] > now) add("impossible", "future", p, `${name}: “${f.label}” ${f.date} is in the future`, [f]);

    // the parents at this person's birth
    const links = parentLinks(p);
    for (const { id, role, adoptive } of links) {
      const parent = byId.get(id), q = parent && facts.get(id);
      if (!parent || !birth) continue;
      const movable = links.some((x) => x.adoptive && x.role === role) ? null : role;   // "Adopted" is offered while that place is free
      const who = displayName(parent) || "Unnamed", born = `${name} was born ${birth.date}`;
      if (q.birth) {
        const both = [birth, q.birth], ages = `the ${role}, ${who}, was born ${q.birth.date}`;
        if (before(birth.span, q.birth.span)) add("impossible", `${role}-younger`, p, `${born}, but ${ages}`, both, true);
        else if (adoptive) { /* their age at the birth says nothing */ }
        else if (under(q.birth.span, birth.span, L.parentMin)) add("impossible", `${role}-too-young`, p, `${born}, and ${ages}: under ${L.parentMin}`, both, true, movable);
        else if (under(q.birth.span, birth.span, L.parentLow)) add("unlikely", `${role}-young`, p, `${born}, and ${ages}: under ${L.parentLow}`, both, true, movable);
        else { const high = role === "mother" ? L.motherHigh : L.fatherHigh; if (over(q.birth.span, birth.span, high)) add("unlikely", `${role}-old`, p, `${born}, and ${ages}: over ${high}`, both, true, movable); }
      }
      const gone = q.death ?? q.events.find((e) => e.is === "burial");
      const spare = role === "father" ? L.fatherDeadDays : 0;
      if ((spare ? gone?.span && birth.span && gone.span[1] + spare < birth.span[0] : before(gone?.span, birth.span))) add("impossible", `${role}-dead`, p, `${born}, ${role === "father" ? "over 10 months " : ""}after the ${role}, ${who}, died (${gone.date})`, [birth, gone], true);
    }
  }

  // children of one mother, one after the other
  const byMother = new Map();
  for (const p of people) { const mum = parentLinks(p).find((x) => x.role === "mother" && !x.adoptive)?.id; if (mum && byId.has(mum) && facts.get(p.id).birth?.span) { if (!byMother.has(mum)) byMother.set(mum, []); byMother.get(mum).push(p); } }
  for (const kids of byMother.values()) {
    const born = (p) => facts.get(p.id).birth;
    kids.sort((a, b) => born(a).span[0] - born(b).span[0]);
    for (let i = 1; i < kids.length; i++) {
      const a = born(kids[i - 1]), b = born(kids[i]);
      if (b.span[0] - a.span[1] > L.twinDays && b.span[1] - a.span[0] < L.siblingDays) add("unlikely", "close-births", kids[i], `${displayName(kids[i - 1])} (${a.date}) and ${displayName(kids[i])} (${b.date}) have the same mother and were born under 8 months apart`, [a, b], true);
    }
  }

  // somebody their own ancestor: each loop once
  const state = new Map();
  for (const start of people) {
    const path = [], walk = [[start.id, 0]];
    while (walk.length) {
      const top = walk[walk.length - 1], [id, step] = top, p = byId.get(id);
      if (step === 0) { if (state.get(id) === 2) { walk.pop(); continue; } state.set(id, 1); path.push(id); }
      const ups = parentLinks(p);
      if (step >= ups.length) { state.set(id, 2); path.pop(); walk.pop(); continue; }
      top[1]++;
      const up = ups[step].id;
      if (!up || !byId.has(up)) continue;
      if (state.get(up) === 1) {
        const loop = path.slice(path.indexOf(up));
        const names = loop.map((x) => displayName(byId.get(x)) || "Unnamed");
        out.push({ id: ["own-ancestor", ...[...loop].sort()].join("|"), level: "impossible", check: "own-ancestor", personId: up, text: `${names[0]} is among their own ancestors: ${[...names, names[0]].join(" ← ")}`, facts: [], family: true, parent: null });
      } else if (state.get(up) !== 2) walk.push([up, 0]);
    }
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "impossible" ? -1 : 1));
}

/** The findings, apart: `open` (to look at) and `aside` (the researcher said "It is right"). */
export function treeCheck(project, opts) {
  const right = new Set(project?.treeChecked ?? []), open = [], aside = [];
  for (const f of treeFindings(project, opts)) (right.has(f.id) ? aside : open).push(f);
  return { open, aside };
}

/** "It is right" (or Look again): kept in the project, so it travels with the bundle. */
export function setTreeChecked(project, id, right) {
  const rest = (project.treeChecked ?? []).filter((x) => x !== id);
  return { ...project, treeChecked: right ? [...rest, id] : rest };
}
