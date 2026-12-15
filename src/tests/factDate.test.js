import { describe, it, expect } from "vitest";
import { factDateOf, checkFactDate, factDateFields, formatFactDate, fuzzyOfFact } from "../models/factDate.js";
import { createEvent } from "../models/project.js";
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
