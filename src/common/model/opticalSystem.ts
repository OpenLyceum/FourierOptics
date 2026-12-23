import { roundSymmetric } from "scenerystack/dot";
import { ComplexField } from "./ComplexField.js";

/** Round to a centered crop with an integer sample index at its first pixel. */
export function evenCrop(bins: number, size: number): number {
  return Math.max(2, Math.min(size, 2 * roundSymmetric(bins / 2)));
}

/** Frequency spacing in cycles/µm for a sample pitch in µm. */
export function spatialFrequencyStep(size: number, pitchUm: number): number {
  return 1 / (size * pitchUm);
}

/** Focal-plane position in mm for frequency in cycles/µm, wavelength in nm and focal length in mm. */
export function focalPlaneCoordinate(frequency: number, wavelengthNm: number, focalLengthMm: number): number {
  const wavelengthUm = wavelengthNm / 1000;
  return wavelengthUm * focalLengthMm * frequency;
}

/** Object-side coherent cutoff in cycles/µm for a circular iris. */
export function coherentCutoff(irisDiameterMm: number, wavelengthNm: number, f1Mm: number): number {
  const wavelengthUm = wavelengthNm / 1000;
  return irisDiameterMm / (2 * wavelengthUm * f1Mm);
}

/**
 * Coherent limiting period in µm. A closed iris gives an infinite period.
 * @internal Exported for unit tests; not part of the application API.
 */
export function smallestResolvedPeriod(irisDiameterMm: number, wavelengthNm: number, f1Mm: number): number {
  return 1 / coherentCutoff(irisDiameterMm, wavelengthNm, f1Mm);
}

/** Object-side incoherent cutoff in cycles/µm for a circular iris. */
export function incoherentCutoff(irisDiameterMm: number, wavelengthNm: number, f1Mm: number): number {
  return 2 * coherentCutoff(irisDiameterMm, wavelengthNm, f1Mm);
}

/** Signed transverse magnification, with both focal lengths in mm. */
export function magnification(f1Mm: number, f2Mm: number): number {
  return -f2Mm / f1Mm;
}

/**
 * Centred, interleaved angular-spectrum transfer for pitch in µm, wavelength in nm,
 * and signed propagation distance in mm. Evanescent bins are zero for either sign.
 */
export function angularSpectrumTransfer(
  size: number,
  pitchUm: number,
  wavelengthNm: number,
  distanceMm: number,
): Float32Array {
  const { data } = new ComplexField(size);
  const frequencyStep = spatialFrequencyStep(size, pitchUm);
  const inverseWavelength = 1000 / wavelengthNm;
  const inverseWavelengthSquared = inverseWavelength * inverseWavelength;
  const phaseScale = 2 * Math.PI * distanceMm * 1000;
  const centre = Math.floor(size / 2);
  for (let y = 0; y < size; y++) {
    const fy = (y - centre) * frequencyStep;
    for (let x = 0; x < size; x++) {
      const fx = (x - centre) * frequencyStep;
      const longitudinalSquared = inverseWavelengthSquared - (fx * fx + fy * fy);
      if (longitudinalSquared >= 0) {
        const phase = phaseScale * Math.sqrt(longitudinalSquared);
        const i = 2 * (y * size + x);
        data[i] = Math.cos(phase);
        data[i + 1] = Math.sin(phase);
      }
    }
  }
  return data;
}

/** Past this many phase cycles across the pupil overlap, a defocused transfer is below 0.001. */
const MAX_DEFOCUS_CYCLES = 32;

/**
 * Centred, interleaved incoherent transfer function of a circular pupil: its normalized
 * autocorrelation, from the continuous formula rather than from sampled pupil bins. An iris
 * wider than the grid's frequency band and rapid defocus phase are therefore handled exactly.
 * The cutoff is the object-side coherent cutoff in cycles/µm. Defocus is in mm on the image
 * side, where frequencies are divided by the magnification `scale`, and is paraxial.
 */
export function incoherentTransfer(
  size: number,
  pitchUm: number,
  cutoff: number,
  wavelengthNm: number,
  defocusMm: number,
  scale: number,
): Float32Array {
  const { data } = new ComplexField(size);
  if (cutoff <= 0) {
    return data;
  }
  const step = spatialFrequencyStep(size, pitchUm);
  // Defocus phase in cycles is half this rate times the squared object-side frequency.
  const defocusRate = (Math.abs(defocusMm) * wavelengthNm) / (scale * scale);
  const evaluate = (frequency: number) => pupilOverlap(frequency, cutoff, defocusRate);
  let transfer = evaluate;
  if (defocusRate > 0) {
    // Tabulate the radial profile finely enough to follow its fastest oscillation.
    const limit = Math.min(2 * cutoff, step * size * Math.SQRT1_2);
    const intervals = Math.ceil(Math.max(512, 32 * defocusRate * cutoff * limit));
    const table = Float64Array.from({ length: intervals + 2 }, (_, i) => evaluate((i * limit) / intervals));
    transfer = (frequency) => {
      const position = Math.min(intervals, (frequency * intervals) / limit);
      const index = Math.floor(position);
      const low = table[index] ?? 0;
      return low + (position - index) * ((table[index + 1] ?? 0) - low);
    };
  }
  const centre = Math.floor(size / 2);
  // The profile is radial, so one quadrant gives all four. Lags of -centre have no positive mirror.
  for (let y = 0; y <= centre; y++) {
    for (let x = 0; x <= centre; x++) {
      const frequency = step * Math.sqrt(x * x + y * y);
      if (frequency >= 2 * cutoff) {
        break;
      }
      const value = transfer(frequency);
      for (const row of [centre - y, centre + y]) {
        for (const column of [centre - x, centre + x]) {
          if (row < size && column < size) {
            data[2 * (row * size + column)] = value;
          }
        }
      }
    }
  }
  return data;
}

/** Normalized overlap of two circular pupils separated by `frequency`, weighted by defocus phase. */
function pupilOverlap(frequency: number, cutoff: number, defocusRate: number): number {
  if (frequency >= 2 * cutoff) {
    return 0;
  }
  const edge = Math.acos(frequency / (2 * cutoff));
  const cyclesPerCutoff = defocusRate * frequency * cutoff;
  const cycles = cyclesPerCutoff * (1 - Math.cos(edge));
  if (cycles === 0) {
    return (2 / Math.PI) * (edge - Math.sin(edge) * Math.cos(edge));
  }
  if (cycles > MAX_DEFOCUS_CYCLES) {
    return 0;
  }
  // Simpson's rule over the pupil angle, which removes the square-root edge of each chord.
  const intervals = 2 * Math.ceil(16 + 8 * cycles);
  let sum = 0;
  for (let i = 0; i <= intervals; i++) {
    const angle = (i * edge) / intervals;
    const weight = i === 0 || i === intervals ? 1 : i % 2 === 1 ? 4 : 2;
    const phase = 2 * Math.PI * cyclesPerCutoff * (Math.cos(angle) - Math.cos(edge));
    sum += weight * Math.sin(angle) ** 2 * Math.cos(phase);
  }
  return ((4 / Math.PI) * sum * edge) / (3 * intervals);
}
