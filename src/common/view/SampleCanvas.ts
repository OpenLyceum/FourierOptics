import { encodeSrgb } from "./spectralColor.js";

/** "peak" keeps the brightest sample in each output pixel. "average" averages their light. */
export type ReductionMode = "peak" | "average";

const CHANNELS = 4;

/** Linear light for each sRGB byte. */
const linearLight = Float32Array.from({ length: 256 }, (_, byte) => {
  const encoded = byte / 255;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
});

/**
 * Shrinks a square RGBA image from `size` to `target` pixels per side. Every source sample
 * contributes, so a peak one sample wide cannot fall between output pixels.
 * @internal Exported for unit tests; not part of the application API.
 */
export function reducePixels(
  source: Uint8ClampedArray,
  size: number,
  target: number,
  mode: ReductionMode,
): Uint8ClampedArray<ArrayBuffer> {
  return mode === "peak" ? keepPeaks(source, size, target) : averageLight(source, size, target);
}

function keepPeaks(source: Uint8ClampedArray, size: number, target: number): Uint8ClampedArray<ArrayBuffer> {
  const output = new Uint8ClampedArray(CHANNELS * target * target);
  const best = new Int32Array(target * target).fill(-1);
  const pixelOf = Int32Array.from({ length: size }, (_, i) => Math.floor(((i + 0.5) * target) / size));
  for (let y = 0; y < size; y++) {
    const row = target * (pixelOf[y] ?? 0);
    for (let x = 0; x < size; x++) {
      const from = CHANNELS * (y * size + x);
      const pixel = row + (pixelOf[x] ?? 0);
      const color = (source[from] ?? 0) + (source[from + 1] ?? 0) + (source[from + 2] ?? 0) + 1;
      const strength = color * (source[from + 3] ?? 0);
      if (strength > (best[pixel] ?? 0)) {
        best[pixel] = strength;
        for (let channel = 0; channel < CHANNELS; channel++) {
          output[CHANNELS * pixel + channel] = source[from + channel] ?? 0;
        }
      }
    }
  }
  return output;
}

/** Averages opaque pixels over the source area that each output pixel covers. */
function averageLight(source: Uint8ClampedArray, size: number, target: number): Uint8ClampedArray<ArrayBuffer> {
  const output = new Uint8ClampedArray(CHANNELS * target * target);
  const light = new Float32Array(3 * target * target);
  // A sample straddles at most two output pixels because the image only shrinks.
  const scale = target / size;
  const first = new Int32Array(size);
  const share = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const pixel = Math.floor(i * scale);
    first[i] = pixel;
    share[i] = Math.min(1, (pixel + 1 - i * scale) / scale);
  }
  const row = new Float32Array(3 * (target + 1));
  const addRow = (y: number, weight: number) => {
    if (weight <= 0 || y >= target) {
      return;
    }
    const start = 3 * target * y;
    for (let i = 0; i < 3 * target; i++) {
      light[start + i] = (light[start + i] ?? 0) + weight * (row[i] ?? 0);
    }
  };
  for (let y = 0; y < size; y++) {
    row.fill(0);
    for (let x = 0; x < size; x++) {
      const from = CHANNELS * (y * size + x);
      const to = 3 * (first[x] ?? 0);
      const near = share[x] ?? 1;
      for (let channel = 0; channel < 3; channel++) {
        const value = linearLight[source[from + channel] ?? 0] ?? 0;
        row[to + channel] = (row[to + channel] ?? 0) + near * value;
        row[to + 3 + channel] = (row[to + 3 + channel] ?? 0) + (1 - near) * value;
      }
    }
    const near = share[y] ?? 1;
    addRow(first[y] ?? 0, near);
    addRow((first[y] ?? 0) + 1, 1 - near);
  }
  const area = scale * scale;
  for (let i = 0; i < target * target; i++) {
    for (let channel = 0; channel < 3; channel++) {
      output[CHANNELS * i + channel] = encodeSrgb((light[3 * i + channel] ?? 0) * area);
    }
    output[CHANNELS * i + 3] = 255;
  }
  return output;
}

/** Holds a square raster and draws it at any scale without dropping samples. */
export class SampleCanvas {
  private readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d");
  private readonly reducedCanvas = document.createElement("canvas");
  private readonly reducedContext = this.reducedCanvas.getContext("2d");
  private readonly reduction: ReductionMode;
  private image: ImageData | undefined;
  private size = 0;
  private reducedSize = 0;

  public constructor(reduction: ReductionMode) {
    this.reduction = reduction;
    this.canvas.width = this.canvas.height = 0;
    this.reducedCanvas.width = this.reducedCanvas.height = 0;
  }

  public createImage(size: number): ImageData | undefined {
    return this.context?.createImageData(size, size);
  }

  public put(image: ImageData, size: number): void {
    if (this.size !== size) {
      this.size = size;
      this.canvas.width = this.canvas.height = size;
    }
    this.image = image;
    this.reducedSize = 0;
    this.context?.putImageData(image, 0, 0);
  }

  public draw(context: CanvasRenderingContext2D, drawSize: number, smooth = false): void {
    if (this.size === 0) {
      return;
    }
    const { a, b } = context.getTransform();
    const pixels = Math.max(1, Math.floor(drawSize * Math.hypot(a, b)));
    context.save();
    context.imageSmoothingEnabled = smooth;
    context.drawImage(pixels < this.size ? this.reduce(pixels) : this.canvas, 0, 0, drawSize, drawSize);
    context.restore();
  }

  private reduce(target: number): HTMLCanvasElement {
    if (this.reducedSize !== target && this.image && this.reducedContext) {
      this.reducedCanvas.width = this.reducedCanvas.height = target;
      const reduced = this.reducedContext.createImageData(target, target);
      reduced.data.set(reducePixels(this.image.data, this.size, target, this.reduction));
      this.reducedContext.putImageData(reduced, 0, 0);
      this.reducedSize = target;
    }
    return this.reducedCanvas;
  }

  public dispose(): void {
    this.image = undefined;
    this.size = this.reducedSize = 0;
    this.canvas.width = this.canvas.height = 0;
    this.reducedCanvas.width = this.reducedCanvas.height = 0;
  }
}
