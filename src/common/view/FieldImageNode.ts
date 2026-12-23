import { Bounds2, clamp } from "scenerystack/dot";
import { CanvasNode } from "scenerystack/scenery";
import Colors from "../../FourierOpticsColors.js";
import { EXPOSURE_DB } from "../../FourierOpticsConstants.js";
import type { FieldDisplayMode, FourierOperations } from "../fourier/FourierEngine.js";
import type { ComplexField } from "../model/ComplexField.js";
import { type ReductionMode, SampleCanvas } from "./SampleCanvas.js";
import { encodeSrgb, wavelengthToLinearRgb } from "./spectralColor.js";

/**
 * Draws a centered crop (or the entire field) with optional display interpolation. When the
 * crop has more samples than the screen has pixels, spectra keep their peaks and object
 * images average their light.
 */
export class FieldImageNode extends CanvasNode {
  private readonly samples: SampleCanvas;
  private imageData: ImageData | undefined;
  private readonly drawSize: number;
  private readonly smooth: boolean;
  private cropSize = 0;
  private wavelengthNm: number | undefined;
  private readonly tint: [number, number, number] = [1, 1, 1];

  public constructor(drawSize: number, reduction: ReductionMode = "average", smooth = false) {
    super({ canvasBounds: new Bounds2(0, 0, drawSize, drawSize), pickable: false });
    this.drawSize = drawSize;
    this.smooth = smooth;
    this.samples = new SampleCanvas(reduction);
  }

  public capture(
    ops: FourierOperations,
    field: ComplexField,
    mode: FieldDisplayMode,
    crop = field.size,
    exposure = EXPOSURE_DB.default as number,
    wavelength?: number,
  ): () => void {
    const tint = this.getTint(wavelength);
    const pixels = ops.display(field, { crop, mode, exposure, tint });
    return () => {
      this.resize(crop);
      if (pixels) {
        this.samples.put(new ImageData(pixels, crop, crop), crop);
      } else {
        this.paintField(field, mode, exposure, tint);
      }
      this.invalidatePaint();
    };
  }

  /** The input object already lives on the CPU, including when its transform runs on the GPU. */
  public paintObjectPhase(field: ComplexField, phaseLimit: number): void {
    this.resize(field.size);
    this.imageData ??= this.samples.createImage(field.size);
    if (!this.imageData) {
      return;
    }
    const pixels = this.imageData.data;
    const zero = Colors.zeroPhaseColorProperty.value;
    const negative = Colors.negativePhaseColorProperty.value;
    const positive = Colors.positivePhaseColorProperty.value;
    for (let i = 0; i < field.data.length; i += 2) {
      const phase = Math.atan2(field.data[i + 1] ?? 0, field.data[i] ?? 0);
      const endpoint = phase < 0 ? negative : positive;
      const amount = clamp(Math.abs(phase) / phaseLimit, 0, 1);
      const pixel = 2 * i;
      pixels[pixel] = zero.red + amount * (endpoint.red - zero.red);
      pixels[pixel + 1] = zero.green + amount * (endpoint.green - zero.green);
      pixels[pixel + 2] = zero.blue + amount * (endpoint.blue - zero.blue);
      pixels[pixel + 3] = 255;
    }
    this.samples.put(this.imageData, field.size);
    this.invalidatePaint();
  }

  private resize(crop: number): void {
    if (this.cropSize !== crop) {
      this.cropSize = crop;
      this.imageData = undefined;
    }
  }

  private getTint(wavelengthNm?: number): [number, number, number] {
    if (wavelengthNm === undefined) {
      return [1, 1, 1];
    }
    if (this.wavelengthNm !== wavelengthNm) {
      wavelengthToLinearRgb(wavelengthNm, this.tint);
      this.wavelengthNm = wavelengthNm;
    }
    const [r, g, b] = this.tint;
    const peak = Math.max(r, g, b);
    return [r / peak, g / peak, b / peak];
  }

  private paintField(
    field: ComplexField,
    mode: FieldDisplayMode,
    exposureDb: number,
    tint: readonly [number, number, number],
  ): void {
    const { size, data } = field;
    const crop = this.cropSize;
    const first = (size - crop) / 2;
    this.imageData ??= this.samples.createImage(crop);
    if (!this.imageData) {
      return;
    }
    const pixels = this.imageData.data;
    const [red, green, blue] = tint;
    let peak = 0;
    for (let i = 0; i < data.length; i += 2) {
      const real = data[i] ?? 0;
      const imaginary = data[i + 1] ?? 0;
      peak = Math.max(peak, real * real + imaginary * imaginary);
    }
    const intensityScale = peak > 0 ? 1 / peak : 0;

    let pixel = 0;
    for (let y = first; y < first + crop; y++) {
      for (let x = first; x < first + crop; x++) {
        const index = 2 * (y * size + x);
        const real = data[index] ?? 0;
        const imaginary = data[index + 1] ?? 0;
        const intensity = (real * real + imaginary * imaginary) * intensityScale;
        if (mode === "phase") {
          paintPhase(pixels, pixel, real, imaginary, Math.sqrt(intensity));
        } else {
          const brightness = displayBrightness(intensity, mode, exposureDb);
          pixels[pixel] = encodeSrgb(brightness * red);
          pixels[pixel + 1] = encodeSrgb(brightness * green);
          pixels[pixel + 2] = encodeSrgb(brightness * blue);
        }
        pixels[pixel + 3] = 255;
        pixel += 4;
      }
    }
    this.samples.put(this.imageData, crop);
  }

  public override paintCanvas(context: CanvasRenderingContext2D): void {
    this.samples.draw(context, this.drawSize, this.smooth);
  }

  public override dispose(): void {
    this.imageData = undefined;
    this.samples.dispose();
    super.dispose();
  }
}

function displayBrightness(intensity: number, mode: Exclude<FieldDisplayMode, "phase">, exposureDb: number): number {
  if (mode === "log") {
    return Math.max(0, 1 + (10 * Math.log10(intensity)) / exposureDb);
  }
  return mode === "amplitude" ? Math.sqrt(intensity) : intensity;
}

function paintPhase(
  pixels: Uint8ClampedArray,
  index: number,
  real: number,
  imaginary: number,
  brightness: number,
): void {
  const hue = ((6 * Math.atan2(imaginary, real)) / (2 * Math.PI) + 6) % 6;
  pixels[index] = encodeSrgb(brightness * hueChannel(hue, 5));
  pixels[index + 1] = encodeSrgb(brightness * hueChannel(hue, 3));
  pixels[index + 2] = encodeSrgb(brightness * hueChannel(hue, 1));
}

/** HSV channel at full saturation, with hue measured in sixths of a turn. */
function hueChannel(hue: number, offset: number): number {
  const k = (hue + offset) % 6;
  return 1 - Math.max(0, Math.min(k, 4 - k, 1));
}
