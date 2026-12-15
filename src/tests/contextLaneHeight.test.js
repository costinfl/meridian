import { describe, it, expect } from "vitest";
import { laneLayout, clampHeight, heightFor, rowsFitting, CTX_H, ROW, MAX_H, MAX_AUTO_ROWS } from "../context/laneLayout.js";

const war = (id, start, end) => ({ id, label: id, start, end });
const WARS = [war("WW1", 1914, 1918), war("Russo-Turkish", 1877, 1878), war("Balkan", 1912, 1913), war("Spanish flu", 1918, 1920), war("Polish-Soviet", 1919, 1921), war("Greco-Turkish", 1919, 1922)];

describe("context lane height (gazetteer review)", () => {
  it("two rows or fewer: the standard height, everything shown", () => {
    expect(laneLayout([]).height).toBe(CTX_H);
    const two = laneLayout([war("a", 1900, 1910), war("b", 1905, 1915)]);
    expect(two).toMatchObject({ height: CTX_H, auto: true });
    expect(two.hidden).toEqual([]);
    expect(rowsFitting(CTX_H)).toBe(2);
  });

  it("overlapping periods make the lane taller, so the dots stay below the last row", () => {
    const four = laneLayout([war("a", 1910, 1920), war("b", 1912, 1922), war("c", 1914, 1924), war("d", 1916, 1926)]);
    expect(four.height).toBe(heightFor(4));
    expect(four.height).toBeGreaterThan(CTX_H);
    expect(four.hidden).toEqual([]);
    const lastRowBottom = 6 + 3 * ROW + 12;
    expect(lastRowBottom).toBeLessThanOrEqual(four.height - 17);          // dots are drawn at height - 17
    expect(laneLayout(WARS).hidden).toEqual([]);
  });

  it("automatic height stops at the cap; the rest is counted", () => {
    const many = Array.from({ length: 9 }, (_, i) => war(`w${i}`, 1900, 1950));
    const l = laneLayout(many);
    expect(l.height).toBe(heightFor(MAX_AUTO_ROWS));
    expect(l.shown).toHaveLength(MAX_AUTO_ROWS);
    expect(l.hidden).toHaveLength(3);
  });

  it("a dragged height wins, on whole rows and within bounds", () => {
    const l = laneLayout([war("a", 1910, 1920), war("b", 1912, 1922), war("c", 1914, 1924), war("d", 1916, 1926)], CTX_H);
    expect(l).toMatchObject({ height: CTX_H, auto: false });
    expect(l.hidden.map((p) => p.id)).toEqual(["c", "d"]);
    expect(clampHeight(10)).toBe(CTX_H);
    expect(clampHeight(5000)).toBeLessThanOrEqual(MAX_H);
    expect(clampHeight(CTX_H + ROW + 7)).toBe(CTX_H + ROW);
  });
});
