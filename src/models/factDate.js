// A timeline fact's date (reviewer decision, 2026-12-15). Births, deaths and events are placed on the board by
// `year`; they may also keep a `month` (1-12) and `day` (1-31) in the calendar they were written in (`calendar`:
// "julian" | "gregorian", set only with a month). Both calendars are shown for a Julian day. Pure helpers; they
// import only the pure date modules of the evidence layer, so the timeline bundle stays small.
import { daysInMonth, fromJdn, fuzzyDate, toJdn } from "../evidence/domain/fuzzyDate.js";
import { convertDate, likelyCalendar } from "../evidence/domain/calendar.js";

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const CALENDARS = ["julian", "gregorian"];
const LABEL = { julian: "Julian", gregorian: "Gregorian" };
/**
 * A date's qualifier (small fixes round, F4): "about" | "before" | "after" | "between" | "estimated" | "calculated",
 * as GEDCOM's ABT / BEF / AFT / BET…AND / EST / CAL. "between" also keeps `yearTo`, the last year. A fact without
 * one is exact, as before.
 */
export const QUALIFIERS = ["about", "before", "after", "between", "estimated", "calculated"];

/** The fact's qualifier, { qualifier, yearTo } (yearTo only for "between"); null for an exact date. */
export function qualifierOf(fact) {
  const q = fact?.qualifier;
  if (!QUALIFIERS.includes(q) || !Number.isInteger(fact?.year)) return null;
  if (q === "between") return Number.isInteger(fact?.yearTo) && fact.yearTo >= fact.year ? { qualifier: q, yearTo: fact.yearTo } : { qualifier: "about", yearTo: null };
  return { qualifier: q, yearTo: null };
}

/**
 * The years a qualified date covers, [first, last] (PR #48 review, b): about / estimated / calculated ±5 years;
 * before: the 50 years up to it; after: the 50 from it; between: its two years. Null for an exact date. The same
 * windows as Matches (resolve/profiles.js factWindow).
 */
export function qualifiedYears(fact) {
  const q = qualifierOf(fact), y = fact?.year;
  if (!q) return null;
  if (q.qualifier === "between") return [y, q.yearTo];
  if (q.qualifier === "before") return [y - 50, y];
  if (q.qualifier === "after") return [y, y + 50];
  return [y - 5, y + 5];
}

/**
 * What the board draws behind a qualified date's marker (PR #48 review, a), in board years [from, to] (the end of
 * the last year): about / estimated / calculated, a whisker of ±5 years; between, a bar over its years; before and
 * after, a tail of 10 years fading away from the date (their window is open). Null for an exact date.
 */
export function boardQualifiedSpan(fact) {
  const q = qualifierOf(fact), y = fact?.year;
  if (!q) return null;
  if (q.qualifier === "between") return { kind: "between", from: y, to: q.yearTo + 1 };
  if (q.qualifier === "before") return { kind: "before", from: y - 10, to: y + 1 };
  if (q.qualifier === "after") return { kind: "after", from: y, to: y + 11 };
  return { kind: "about", from: y - 5, to: y + 6 };
}

const int = (v) => (v === "" || v == null ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);

/** The date parts of a fact: { year, month, day, calendar } (null where unknown; calendar only with a month). */
export function factDateOf(fact) {
  const year = Number.isInteger(fact?.year) ? fact.year : null;
  const month = year != null && Number.isInteger(fact?.month) ? fact.month : null;
  const day = month != null && Number.isInteger(fact?.day) ? fact.day : null;
  const calendar = month != null ? (CALENDARS.includes(fact?.calendar) ? fact.calendar : likelyCalendar(year, month, day)) : null;
  return { year, month, day, calendar };
}

/**
 * Check date parts typed in a form (strings or numbers). Returns { ok, value: { year, month, day, calendar }, error }.
 * A day needs a month; the day must exist in that month in that calendar (29 Feb 1900 is Julian only).
 */
export function checkFactDate({ year, month, day, calendar, qualifier, yearTo }) {
  const y = int(year), m = int(month), d = int(day);
  if (y == null || Number.isNaN(y)) return { ok: false, error: "Type a year." };
  if (Number.isNaN(m) || (m != null && (m < 1 || m > 12))) return { ok: false, error: "The month must be 1 to 12." };
  if (Number.isNaN(d)) return { ok: false, error: "The day must be a number." };
  if (d != null && m == null) return { ok: false, error: "Choose a month for the day." };
  const cal = m == null ? null : CALENDARS.includes(calendar) ? calendar : likelyCalendar(y, m, d);
  if (d != null && (d < 1 || d > daysInMonth(y, m, cal))) return { ok: false, error: `${MONTH_NAMES[m - 1]} ${y} has no day ${d} in the ${LABEL[cal]} calendar.` };
  const value = { year: y, month: m, day: d, calendar: cal };
  if (qualifier && qualifier !== "exact") {
    if (!QUALIFIERS.includes(qualifier)) return { ok: false, error: "Choose how the date is known." };
    value.qualifier = qualifier;
    if (qualifier === "between") {
      const t = int(yearTo);
      if (t == null || Number.isNaN(t)) return { ok: false, error: "Type the last year for between." };
      if (t < y) return { ok: false, error: `The last year must be ${y} or later.` };
      value.yearTo = t;
    }
  }
  return { ok: true, value };
}

/** The fields to store on a fact: { year, month, day, calendar }, with absent parts set to undefined (removed). */
export const factDateFields = ({ year, month, day, calendar, qualifier, yearTo }) => ({
  year, month: month ?? undefined, day: month != null ? day ?? undefined : undefined, calendar: month != null ? calendar : undefined,
  qualifier: QUALIFIERS.includes(qualifier) ? qualifier : undefined, yearTo: qualifier === "between" ? yearTo : undefined,
});

const one = ({ year, month, day }) => (day != null ? `${day} ${MONTH_NAMES[month - 1]} ${year}` : `${MONTH_NAMES[month - 1]} ${year}`);

/**
 * "1850", "March 1850", "12 March 1850", or for a Julian day "12 March 1850 (Julian) = 24 March 1850 (Gregorian)".
 * With `both: false`, only the date as written (with its calendar when Julian).
 */
export function formatFactDate(fact, { both = true } = {}) {
  const q = qualifierOf(fact), base = exactText(fact, both);
  if (!q) return base;
  return q.qualifier === "between" ? `between ${base} and ${q.yearTo}` : `${q.qualifier} ${base}`;
}

function exactText(fact, both) {
  const f = factDateOf(fact);
  if (f.year == null) return fact?.year != null ? String(fact.year) : "";
  if (f.month == null) return String(f.year);
  if (f.calendar !== "julian") return one(f);
  if (f.day == null || !both) return `${one(f)} (Julian)`;
  return `${one(f)} (Julian) = ${one(convertDate({ year: f.year, month: f.month, day: f.day }, "julian", "gregorian"))} (Gregorian)`;
}

/** The fact's date as a FuzzyDate (year, month or day precision, in its calendar); null without a usable year. */
export function fuzzyOfFact(fact, asWritten = null) {
  const f = factDateOf(fact);
  if (f.year == null || f.year < 1 || f.year > 9999) return null;
  return fuzzyDate({ asWritten: asWritten ?? formatFactDate(fact, { both: false }), year: f.year, month: f.month, day: f.day, calendar: f.calendar ?? "gregorian" });
}

/**
 * Where a fact sits on the board's year axis (review answer b on PR #23). A year-only fact sits at the start of its
 * year, as before; a fact with a month sits at its real moment, read from its Gregorian equal (so a Julian
 * 25 December 1850, which is 6 January 1851, sits just after 1851): the middle of the day, or of the month alone.
 */
export function boardYearOf(fact) {
  const span = jdnSpan(fact);
  return span ? yearAt((span[0] + span[1]) / 2) : fact?.year ?? null;
}

// [first day, day after the last] of a dated fact as Julian Day Numbers; null without a year and month
function jdnSpan(fact) {
  const f = factDateOf(fact);
  if (f.year == null || f.month == null) return null;
  const from = toJdn(f.year, f.month, f.day ?? 1, f.calendar);
  return [from, f.day != null ? from + 1 : from + daysInMonth(f.year, f.month, f.calendar)];
}

/**
 * The stretch of the board's year axis a dated fact covers, [from, to] in fractional Gregorian years: its day, or its
 * month alone. Null for a year-only fact (or no year). Read through the Julian Day Number, so a Julian date sits at
 * its real moment.
 */
export function boardSpanOf(fact) {
  const span = jdnSpan(fact);
  return span ? span.map(yearAt) : null;
}

// a Julian Day Number (whole, at the start of a day) as a fractional Gregorian year
function yearAt(jdn) {
  const y = fromJdn(Math.floor(jdn), "gregorian").year;
  const start = toJdn(y, 1, 1, "gregorian"), end = toJdn(y + 1, 1, 1, "gregorian");
  return y + (jdn - start) / (end - start);
}

/* ---------- ranges: roles, groups and eras (reviewer decision, 2026-12-16) ----------
   `start` and `end` stay whole years; each end may also keep a month and day in its own calendar:
   startMonth / startDay / startCalendar and endMonth / endDay / endCalendar. A start sits at the beginning of its
   day or month, an end with a month at the end of it; a year alone keeps its old place (the start of that year). */

const KEYS = { start: ["start", "startMonth", "startDay", "startCalendar"], end: ["end", "endMonth", "endDay", "endCalendar"] };

/** One end of a range as a fact-like date { year, month, day, calendar } (calendar guessed when not stored). */
export function rangeEnd(item, which) {
  const [y, m, d, c] = KEYS[which];
  return factDateOf({ year: item?.[y], month: item?.[m], day: item?.[d], calendar: item?.[c] });
}

/** The fields to store for one end, from { year, month, day, calendar }; absent parts are undefined (removed). */
export function rangeEndFields(which, value) {
  const [y, m, d, c] = KEYS[which];
  const f = factDateFields(value);
  return { [y]: f.year, [m]: f.month, [d]: f.day, [c]: f.calendar };
}

/** "1900 – 1910", "12 March 1900 (Julian) – March 1910" (Julian days also in Gregorian, as for facts). */
export function formatRange(item, { both = true } = {}) {
  const a = formatFactDate(rangeEnd(item, "start"), { both }) || String(item?.start ?? "");
  const b = formatFactDate(rangeEnd(item, "end"), { both }) || String(item?.end ?? "");
  return `${a} – ${b}`;
}

/** Where a range starts on the board: the beginning of its start day or month; a year alone, that year. */
export function boardStartOf(item) {
  return boardSpanOf(rangeEnd(item, "start"))?.[0] ?? item?.start ?? null;
}

/** Where a range ends on the board: the end of its end day or month; a year alone, that year (as before). */
export function boardEndOf(item) {
  return boardSpanOf(rangeEnd(item, "end"))?.[1] ?? item?.end ?? null;
}

/**
 * Check a range typed in a form: { start: {year, month, day, calendar}, end: {…} } (strings or numbers).
 * Returns { ok, value: { start, end }, error }. Years alone in the wrong order are swapped, as before; a dated start
 * after a dated end is an error (by real moment, so calendars may differ).
 */
export function checkRange({ start, end }) {
  const a = checkFactDate(start), b = checkFactDate(end);
  if (!a.ok) return { ok: false, error: `From: ${a.error}` };
  if (!b.ok) return { ok: false, error: `To: ${b.error}` };
  let s = a.value, e = b.value;
  if (s.month == null && e.month == null) {
    if (s.year > e.year) [s, e] = [e, s];
    return { ok: true, value: { start: s, end: e } };
  }
  const from = boardSpanOf(s)?.[0] ?? s.year, to = boardSpanOf(e)?.[1] ?? e.year;
  if (from > to) return { ok: false, error: "The start comes after the end." };
  return { ok: true, value: { start: s, end: e } };
}

/** Whole years of age at a board position (as boardYearOf gives), from the birth's position. */
export const ageAt = (birth, at) => Math.floor(at - boardYearOf(birth) + 1e-9);
