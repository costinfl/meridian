import { describe, it, expect } from "vitest";
import { rotatePoint, unrotatePoint, rotateBox, unrotateBox, rotatedSize } from "../evidence/index.js";

describe("page orientation geometry", () => {
  it("turns points clockwise and back, for every rotation", () => {
    expect(rotatePoint(0, 0, 90)).toEqual([1, 0]);           // top-left goes to top-right
    expect(rotatePoint(0, 0, 180)).toEqual([1, 1]);
    expect(rotatePoint(0, 0, 270)).toEqual([0, 1]);
    expect(rotatePoint(0.2, 0.3, 0)).toEqual([0.2, 0.3]);
    for (const r of [0, 90, 180, 270, -90, 450]) {
      const [u, v] = rotatePoint(0.2, 0.7, r);
      const [x, y] = unrotatePoint(u, v, r);
      expect(x).toBeCloseTo(0.2); expect(y).toBeCloseTo(0.7);
    }
  });
  it("turns boxes (kept as x0<x1, y0<y1) and sizes", () => {
    const b = { x0: 0.1, y0: 0.2, x1: 0.4, y1: 0.3 };
    expect(rotateBox(b, 90)).toEqual({ x0: 0.7, y0: 0.1, x1: 0.8, y1: 0.4 });
    for (const r of [0, 90, 180, 270]) {
      const back = unrotateBox(rotateBox(b, r), r);
      for (const k of ["x0", "y0", "x1", "y1"]) expect(back[k]).toBeCloseTo(b[k]);
    }
    expect(rotatedSize(1000, 1400, 90)).toEqual({ width: 1400, height: 1000 });
    expect(rotatedSize(1000, 1400, 180)).toEqual({ width: 1000, height: 1400 });
  });
});
