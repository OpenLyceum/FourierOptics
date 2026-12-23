import { Vector2 } from "scenerystack/dot";
import { describe, expect, it } from "vitest";
import { FrameRecomputeScheduler } from "../../src/common/view/FrameRecomputeScheduler.js";
import { SpatialFrequenciesModel } from "../../src/spatial-frequencies/model/SpatialFrequenciesModel.js";

describe("SpatialFrequenciesModel", () => {
  it("starts with one grating and resets all controls", () => {
    const model = new SpatialFrequenciesModel();
    const [first, second] = model.gratings;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!(first && second)) {
      throw new Error("Expected a three-grating model.");
    }
    expect(model.gratings.map((grating) => grating.enabledProperty.value)).toEqual([true, false, false]);
    expect(first.periodProperty.value).toBe(8);
    first.enabledProperty.value = false;
    second.enabledProperty.value = true;
    first.periodProperty.value = 17;
    first.angleProperty.value = 105;
    first.contrastProperty.value = 0.9;
    first.phaseProperty.value = 32;
    model.barsProperty.value = true;
    model.selectedGratingProperty.value = 2;
    model.exposureProperty.value = 80;
    model.reset();
    expect(first.inputs.map((property) => property.value)).toEqual([true, 8, 0, 0.65, 0]);
    expect(second.enabledProperty.value).toBe(false);
    expect(model.barsProperty.value).toBe(false);
    expect(model.selectedGratingProperty.value).toBe(0);
    expect(model.exposureProperty.value).toBe(50);
    model.dispose();
  });

  it("round-trips a frequency vector and places the conjugate peaks at the corresponding bins", () => {
    const model = new SpatialFrequenciesModel();
    const grating = model.gratings[0];
    if (!grating) {
      throw new Error("Expected a grating.");
    }
    const vector = new Vector2(12 * model.frequencyStep, -5 * model.frequencyStep);
    model.setFrequency(grating, vector);
    const frequency = model.getFrequency(grating);
    expect(frequency.x).toBeCloseTo(vector.x, 9);
    expect(frequency.y).toBeCloseTo(vector.y, 9);
    expect(grating.periodProperty.value).toBeCloseTo(model.size / 13);
    model.recompute();
    const center = model.size / 2;
    const [positive] = model.spectrum.get(center + 12, center - 5);
    const [negative] = model.spectrum.get(center - 12, center + 5);
    const [dc] = model.spectrum.get(center, center);
    expect(positive).toBeCloseTo(negative, 5);
    expect(positive / dc).toBeCloseTo(grating.contrastProperty.value / 2, 5);
    model.setFrequency(grating, Vector2.ZERO);
    expect(grating.periodProperty.value).toBe(grating.periodProperty.range.max);
    expect(grating.angleProperty.value).toBeLessThan(0);
    model.dispose();
  });

  it("rounds gratings to whole cycles across the grid so the spectrum has no leakage", () => {
    const model = new SpatialFrequenciesModel();
    const grating = model.gratings[0];
    if (!grating) {
      throw new Error("Expected a grating.");
    }
    // 256 / 10 = 25.6 cycles across the grid, which rounds to 26.
    grating.periodProperty.value = 10;
    grating.angleProperty.value = 3;
    const step = model.frequencyStep;
    const frequency = model.getFrequency(grating);
    expect(frequency.x / step).toBe(26);
    expect(frequency.y / step).toBe(1);
    expect(model.getEffectiveSpec(grating).period).toBeCloseTo(1 / Math.hypot(26 * step, step), 9);
    model.recompute();
    const intensity = model.spectrum.intensity();
    const peak = Math.max(...intensity);
    // DC and the conjugate pair are the only bins within 100 dB of the peak.
    expect(intensity.filter((value) => value > peak * 1e-10).length).toBe(3);

    // Dragging a peak lands on a bin and the controls show the represented grating.
    model.setFrequency(grating, new Vector2(7.4 * step, -2.6 * step));
    expect(grating.periodProperty.value).toBeCloseTo(1 / Math.hypot(7 * step, 3 * step), 9);
    expect(grating.angleProperty.value).toBeCloseTo((Math.atan2(-3, 7) * 180) / Math.PI, 9);
    model.dispose();
  });

  it("keeps the transmission of combined gratings between 0 and 1", () => {
    const model = new SpatialFrequenciesModel();
    expect(model.contrastScaleProperty.value).toBe(1);
    for (const grating of model.gratings) {
      grating.enabledProperty.value = true;
    }
    expect(model.contrastScaleProperty.value).toBeCloseTo(1 / 1.25, 9);
    for (const grating of model.gratings) {
      grating.contrastProperty.value = 1;
    }
    expect(model.contrastScaleProperty.value).toBeCloseTo(1 / 3, 9);
    model.recompute();
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < model.object.data.length; i += 2) {
      low = Math.min(low, model.object.data[i] ?? 0);
      high = Math.max(high, model.object.data[i] ?? 0);
    }
    expect(low).toBeGreaterThan(-1e-6);
    expect(high).toBeCloseTo(1, 5);
    model.dispose();
  });

  it.each([3.2, 0.64])("steps a peak by %d bins through the center and out the other side", (bins) => {
    const model = new SpatialFrequenciesModel();
    const grating = model.gratings[0];
    if (!grating) {
      throw new Error("Expected a grating.");
    }
    const left = new Vector2(-bins * model.frequencyStep, 0);
    const start = model.getFrequency(grating).x;
    for (let press = 0; press < 80; press++) {
      model.moveFrequency(grating, left);
    }
    expect(model.getFrequency(grating).x).toBeLessThan(-start);
    for (let press = 0; press < 160; press++) {
      model.moveFrequency(grating, left.negated());
    }
    expect(model.getFrequency(grating).x).toBeGreaterThan(start);
    model.dispose();
  });

  it("describes odd square-wave harmonics and coalesces edits between frames", () => {
    const model = new SpatialFrequenciesModel();
    let recomputes = 0;
    const scheduler = new FrameRecomputeScheduler(model.inputsChangedEmitter, () => () => {
      model.recompute();
      recomputes++;
    });
    scheduler.step();
    scheduler.step();
    expect(recomputes).toBe(1);
    model.barsProperty.value = true;
    model.gratings[0]?.periodProperty.set(12);
    model.gratings[0]?.angleProperty.set(45);
    expect(recomputes).toBe(1);
    scheduler.step();
    scheduler.step();
    expect(recomputes).toBe(2);
    expect(model.harmonics.map(({ amplitude }) => amplitude)).toEqual([1, 0, 1 / 3, 0, 1 / 5, 0, 1 / 7]);
    const center = model.size / 2;
    const fundamentalBin = model.size / 32;
    const magnitude = (order: number) => Math.hypot(...model.spectrum.get(center + fundamentalBin * order, center));
    expect(magnitude(2) / magnitude(1)).toBeLessThan(1e-6);
    // Subpixel averaging attenuates the sampled third harmonic slightly.
    expect(Math.abs(magnitude(3) / magnitude(1) - 1 / 3)).toBeLessThan(0.01);
    scheduler.dispose();
    expect(model.inputsChangedEmitter.getListenerCount()).toBe(0);
    model.dispose();
  });
});
