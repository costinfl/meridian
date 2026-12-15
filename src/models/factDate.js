// A timeline fact's date (reviewer decision, 2026-12-15). Births, deaths and events are placed on the board by
// `year`; they may also keep a `month` (1-12) and `day` (1-31) in the calendar they were written in (`calendar`:
// "julian" | "gregorian", set only with a month). Both calendars are shown for a Julian day. Pure helpers; they
// import only the pure date modules of the evidence layer, so the timeline bundle stays small.
import { daysInMonth, fuzzyDate } from "../evidence/domain/fuzzyDate.js";
import { convertDate, likelyCalendar } from "../evidence/domain/calendar.js";

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const CALENDARS = ["julian", "gregorian"];
const LABEL = { julian: "Julian", gregorian: "Gregorian" };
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
export function checkFactDate({ year, month, day, calendar }) {
  const y = int(year), m = int(month), d = int(day);
  if (y == null || Number.isNaN(y)) return { ok: false, error: "Type a year." };
  if (Number.isNaN(m) || (m != null && (m < 1 || m > 12))) return { ok: false, error: "The month must be 1 to 12." };
  if (Number.isNaN(d)) return { ok: false, error: "The day must be a number." };
  if (d != null && m == null) return { ok: false, error: "Choose a month for the day." };
  const cal = m == null ? null : CALENDARS.includes(calendar) ? calendar : likelyCalendar(y, m, d);
  if (d != null && (d < 1 || d > daysInMonth(y, m, cal))) return { ok: false, error: `${MONTH_NAMES[m - 1]} ${y} has no day ${d} in the ${LABEL[cal]} calendar.` };
  return { ok: true, value: { year: y, month: m, day: d, calendar: cal } };
}

/** The fields to store on a fact: { year, month, day, calendar }, with absent parts set to undefined (removed). */
export const factDateFields = ({ year, month, day, calendar }) => ({
  year, month: month ?? undefined, day: month != null ? day ?? undefined : undefined, calendar: month != null ? calendar : undefined,
});

const one = ({ year, month, day }) => (day != null ? `${day} ${MONTH_NAMES[month - 1]} ${year}` : `${MONTH_NAMES[month - 1]} ${year}`);

/**
 * "1850", "March 1850", "12 March 1850", or for a Julian day "12 March 1850 (Julian) = 24 March 1850 (Gregorian)".
 * With `both: false`, only the date as written (with its calendar when Julian).
 */
export function formatFactDate(fact, { both = true } = {}) {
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
