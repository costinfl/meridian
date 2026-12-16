import { describe, it, expect } from "vitest";
import { factDateOf, checkFactDate, factDateFields, formatFactDate, fuzzyOfFact, boardYearOf, ageAt, rangeEnd, rangeEndFields, formatRange, boardStartOf, boardEndOf, checkRange, boardSpanOf } from "../models/factDate.js";
import { createEvent, createPeriod, createGroup, createEra } from "../models/project.js";
import { fromJdn } from "../evidence/index.js";

describe("a fact's day and month (reviewer decision, 2026-12-15)", () => {
  it("checks the day against the month and the calendar", () => {
    expect(checkFactDate({ year: "1850", month: "4", day: "31", calendar: "gregorian" })).toMatchObject({ ok: false, error: "April 1850 has no day 31 in the Gregorian calendar." });
    expect(checkFactDate({ year: 1900, month: 2, day: 29, calendar: "julian" })).toMatchObject({ ok: true, value: { year: 1900, month: 2, day: 29, calendar: "julian" } });
    expect(checkFactDate({ year: 1900, month: 2, day: 29, calendar: "gregorian" })).toMatchObject({ ok: false });
    expect(checkFactDate({ year: 1850, month: "", day: "12" })).toMatchObject({ ok: false, error: "Choose a month for the day." });
    expect(checkFactDate({ year: "", month: 3 })).toMatchObject({ ok: false, error: "Type a year." });
    expect(checkFactDate({ year: 1850, month: 13 })).toMatchObject({ ok: false, error: "The month must be 1 to 12." });
    expect(checkFactDate({ year: 1850 }).value).toEqual({ year: 1850, month: null, day: null, calendar: null });
  });

  it("guesses Julian before 1919 and Gregorian after, when no calendar is chosen", () => {
    expect(checkFactDate({ year: 1850, month: 3, day: 12 }).value.calendar).toBe("julian");
    expect(checkFactDate({ year: 1925, month: 3, day: 12 }).value.calendar).toBe("gregorian");
    expect(factDateOf({ year: 1850, month: 3 })).toEqual({ year: 1850, month: 3, day: null, calendar: "julian" });
    expect(factDateOf({ year: 1850, day: 12 })).toEqual({ year: 1850, month: null, day: null, calendar: null });   // a day needs a month
  });

  it("shows the date as written, and its Gregorian equal for a Julian day", () => {
    expect(formatFactDate({ year: 1850 })).toBe("1850");
    expect(formatFactDate({ year: 1850, month: 3, calendar: "gregorian" })).toBe("March 1850");
    expect(formatFactDate({ year: 1925, month: 3, day: 12, calendar: "gregorian" })).toBe("12 March 1925");
    expect(formatFactDate({ year: 1850, month: 3, day: 12, calendar: "julian" })).toBe("12 March 1850 (Julian) = 24 March 1850 (Gregorian)");
    expect(formatFactDate({ year: 1850, month: 3, day: 12, calendar: "julian" }, { both: false })).toBe("12 March 1850 (Julian)");
    expect(formatFactDate({ year: 1850, month: 12, day: 25, calendar: "julian" })).toBe("25 December 1850 (Julian) = 6 January 1851 (Gregorian)");
  });

  it("stores only the parts that are known; createEvent keeps them", () => {
    expect(factDateFields({ year: 1850, month: null, day: null, calendar: null })).toEqual({ year: 1850, month: undefined, day: undefined, calendar: undefined });
    const e = createEvent({ year: 1850, month: 3, day: 12, calendar: "julian", label: "Baptism" });
    expect(e).toMatchObject({ year: 1850, month: 3, day: 12, calendar: "julian" });
    expect(createEvent({ year: 1850, label: "x" })).not.toHaveProperty("month");
  });

  it("gives a FuzzyDate for the evidence layer", () => {
    const fd = fuzzyOfFact({ year: 1850, month: 3, day: 12, calendar: "julian" }, "12 March 1850 (Julian)");
    expect(fd).toMatchObject({ precision: "day", calendar: "julian", asWritten: "12 March 1850 (Julian)" });
    expect(fromJdn(fd.earliestDay, "gregorian")).toMatchObject({ year: 1850, month: 3, day: 24 });
    expect(fuzzyOfFact({ year: 1850, month: 3, calendar: "gregorian" })).toMatchObject({ precision: "month" });
    expect(fuzzyOfFact({ year: 1850 })).toMatchObject({ precision: "year" });
  });
});

describe("a fact's place on the board (PR #23 review, b)", () => {
  it("a year alone sits at the start of the year; a day or month at its moment", () => {
    expect(boardYearOf({ year: 1850 })).toBe(1850);
    expect(boardYearOf({ year: 1925, month: 7, day: 2, calendar: "gregorian" })).toBeCloseTo(1925.5, 2);
    expect(boardYearOf({ year: 1925, month: 1, calendar: "gregorian" })).toBeCloseTo(1925 + 15.5 / 365, 3);   // middle of January
    expect(boardYearOf({ year: 1850, month: 12, day: 25, calendar: "julian" })).toBeGreaterThan(1851);        // = 6 January 1851
    expect(boardYearOf({ year: 1850, month: 12, day: 25, calendar: "julian" })).toBeLessThan(1851.05);
    const order = [{ month: 3, day: 12 }, { month: 3, day: 13 }, { month: 10, day: 1 }].map((d) => boardYearOf({ year: 1875, calendar: "julian", ...d }));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("the age at a point counts from the birth's day", () => {
    const birth = { year: 1850, month: 3, day: 12, calendar: "gregorian" };
    expect(ageAt(birth, 1851.1)).toBe(0);                                             // February 1851: not yet one
    expect(ageAt(birth, 1851.3)).toBe(1);
    expect(ageAt({ year: 1850 }, 1851.1)).toBe(1);                                    // a year alone: as before
  });
});

describe("a role, group or era with days and months (reviewer decision, 2026-12-16)", () => {
  const role = { start: 1900, startMonth: 3, startDay: 12, startCalendar: "julian", end: 1910, endMonth: 3, endCalendar: "gregorian" };

  it("reads each end as a fact date and stores only the known parts", () => {
    expect(rangeEnd(role, "start")).toEqual({ year: 1900, month: 3, day: 12, calendar: "julian" });
    expect(rangeEnd(role, "end")).toEqual({ year: 1910, month: 3, day: null, calendar: "gregorian" });
    expect(rangeEnd({ start: 1900, end: 1910 }, "end")).toEqual({ year: 1910, month: null, day: null, calendar: null });
    expect(rangeEndFields("start", { year: 1900, month: null, day: null, calendar: null })).toEqual({ start: 1900, startMonth: undefined, startDay: undefined, startCalendar: undefined });
    expect(rangeEndFields("end", { year: 1910, month: 3, day: null, calendar: "gregorian" })).toEqual({ end: 1910, endMonth: 3, endDay: undefined, endCalendar: "gregorian" });
    for (const make of [createPeriod, createGroup, createEra]) {
      const item = make({ ...role, label: "x" });
      expect(item).toMatchObject(role);
      expect(make({ start: 1900, end: 1910 })).not.toHaveProperty("startMonth");
    }
  });

  it("shows the range as written, the Julian day also in Gregorian", () => {
    expect(formatRange({ start: 1900, end: 1910 })).toBe("1900 – 1910");
    expect(formatRange(role)).toBe("12 March 1900 (Julian) = 25 March 1900 (Gregorian) – March 1910");
    expect(formatRange(role, { both: false })).toBe("12 March 1900 (Julian) – March 1910");
  });

  it("starts at the beginning of the start day or month and ends at the end of the end day or month", () => {
    expect(boardStartOf({ start: 1900, end: 1910 })).toBe(1900);                // a year alone keeps its old place
    expect(boardEndOf({ start: 1900, end: 1910 })).toBe(1910);
    expect(boardStartOf({ start: 1910, startMonth: 3, startCalendar: "gregorian", end: 1911 })).toBeCloseTo(1910 + 59 / 365, 6);   // 1 March 1910
    expect(boardEndOf({ start: 1900, end: 1910, endMonth: 3, endCalendar: "gregorian" })).toBeCloseTo(1910 + 90 / 365, 6);         // after 31 March 1910
    expect(boardEndOf({ start: 1900, end: 1910, endMonth: 12, endDay: 31, endCalendar: "gregorian" })).toBe(1911);
    // a Julian end of December 1850 is in the first days of January 1851
    expect(boardEndOf({ start: 1850, end: 1850, endMonth: 12, endDay: 31, endCalendar: "julian" })).toBeCloseTo(1851 + 12 / 365, 6);
    // the middle of a day is still where an event of that day sits
    const [a, b] = boardSpanOf({ year: 1900, month: 3, day: 12, calendar: "julian" });
    expect((a + b) / 2).toBeCloseTo(boardYearOf({ year: 1900, month: 3, day: 12, calendar: "julian" }), 9);
  });

  it("checks each end and their order", () => {
    const end = (year, month = "", day = "", calendar = null) => ({ year, month, day, calendar });
    expect(checkRange({ start: end("1910"), end: end("1900") })).toMatchObject({ ok: true, value: { start: { year: 1900 }, end: { year: 1910 } } });   // years alone: swapped, as before
    expect(checkRange({ start: end("1900", "", "12"), end: end("1910") })).toMatchObject({ ok: false, error: "From: Choose a month for the day." });
    expect(checkRange({ start: end("1900"), end: end("1910", "2", "30", "gregorian") })).toMatchObject({ ok: false, error: "To: February 1910 has no day 30 in the Gregorian calendar." });
    expect(checkRange({ start: end("1910", "5"), end: end("1910", "3") })).toMatchObject({ ok: false, error: "The start comes after the end." });
    expect(checkRange({ start: end("1910", "3"), end: end("1910", "3") }).ok).toBe(true);   // one month
    // by real moment: 13 March Gregorian is 1 March Julian, before 5 March Julian
    expect(checkRange({ start: end("1900", "3", "13", "gregorian"), end: end("1900", "3", "5", "julian") }).ok).toBe(true);
    expect(checkRange({ start: end("1900", "3", "20", "gregorian"), end: end("1900", "3", "5", "julian") }).ok).toBe(false);
  });
});
