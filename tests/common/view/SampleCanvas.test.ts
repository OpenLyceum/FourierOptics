import { describe, expect, it } from "vitest";
import { reducePixels } from "../../../src/common/view/SampleCanvas.js";

function image(size: number, brightness: (x: number, y: number) => number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(4 * size * size);
  for (let i = 0; i < size * size; i++) {
    pixels.fill(brightness(i % size, Math.floor(i / size)), 4 * i, 4 * i + 3);
    pixels[4 * i + 3] = 255;
  }
  return pixels;
}

describe("reducePixels", () => {
  it.each([
    [288, 226],
    [576, 424],
    [96, 41],
  ])("keeps a single bright bin at every position when %i bins are drawn in %i pixels", (size, target) => {
    for (let bin = 0; bin < size; bin++) {
      const pixels = new Uint8ClampedArray(4 * size * size);
      pixels.fill(255, 4 * (bin * size + bin), 4 * (bin * size + bin) + 4);
      const reduced = reducePixels(pixels, size, target, "peak");
      const expected = Math.floor(((bin + 0.5) * target) / size);
      expect(reduced[4 * (expected * target + expected)]).toBe(255);
    }
  });

  it("averages light instead of turning fine bars into irregular coarse ones", () => {
    const flat = reducePixels(
      image(64, (x) => (x % 2 === 0 ? 255 : 0)),
      64,
      32,
      "average",
    );
    // Half of the light encodes to sRGB 188.
    expect(new Set(flat.filter((_, i) => i % 4 !== 3))).toEqual(new Set([188]));
    const uniform = reducePixels(
      image(100, () => 120),
      100,
      37,
      "average",
    );
    for (let i = 0; i < uniform.length; i += 4) {
      expect(Math.abs((uniform[i] ?? 0) - 120)).toBeLessThanOrEqual(1);
    }
  });
});
