// biome-ignore-all lint/style/noNonNullAssertion: Internal array indices are bounded by the checked field, transfer and intensity sizes.
import { ComplexField } from "../../model/ComplexField.js";
import { fft2d, fftshift, ifftshift } from "../../model/fft2d.js";
import type { FourierEngine, FourierOperations, ImagingMode } from "../FourierEngine.js";

/** CPU reference implementation with caller-owned inputs and outputs. */
export class CpuFourierEngine implements FourierEngine, FourierOperations {
  public readonly backend = "cpu";
  public readonly size: number;
  private intensitySpectrum: ComplexField | undefined;
  private disposed = false;

  public constructor(size: number) {
    ComplexField.checkSize(size);
    this.size = size;
  }

  public submit<T>(encode: (operations: FourierOperations) => T): T {
    this.checkActive();
    return encode(this);
  }

  public forward(input: ComplexField, outSpectrum: ComplexField): void {
    this.checkFields(input, outSpectrum);
    outSpectrum.data.set(input.data);
    this.transformCentred(outSpectrum, false);
  }

  public filterAndInverse(
    spectrum: ComplexField,
    mask: Float32Array,
    outImage: ComplexField,
    mode: ImagingMode = "ideal",
  ): void {
    this.checkFields(spectrum, outImage);
    this.checkTransmission(mask);
    outImage.data.set(spectrum.data);
    outImage.multiplyByMask(mask);
    this.toImage(outImage, mode);
  }

  public propagate(field: ComplexField, transfer: Float32Array, out: ComplexField): void {
    this.checkTransmission(transfer);
    this.forward(field, out);
    out.multiplyByMask(transfer);
    this.toImage(out, "ideal");
  }

  public filterIntensity(
    inputIntensity: Float32Array,
    transfer: Float32Array,
    outIntensity: Float32Array,
    mode: ImagingMode = "4f",
  ): void {
    this.checkActive();
    this.checkTransmission(transfer);
    const size = this.size;
    const sampleCount = size * size;
    if (inputIntensity.length !== sampleCount || outIntensity.length !== sampleCount) {
      throw new RangeError("Intensities must have one real value per grid sample.");
    }

    this.intensitySpectrum ??= new ComplexField(size);
    const spectrum = this.intensitySpectrum;
    for (let i = 0; i < sampleCount; i++) {
      spectrum.data[2 * i] = inputIntensity[i]!;
      spectrum.data[2 * i + 1] = 0;
    }
    this.transformCentred(spectrum, false);

    spectrum.multiplyByMask(transfer);
    this.toImage(spectrum, mode);
    // Taking the real part also projects any unpaired Nyquist terms onto
    // the Hermitian component of the sampled spectrum.
    for (let i = 0; i < sampleCount; i++) {
      outIntensity[i] = spectrum.data[2 * i]!;
    }
  }

  public swapPhase(amplitude: ComplexField, phase: ComplexField, output: ComplexField): void {
    this.checkFields(amplitude, output);
    this.checkFields(phase, output);
    for (let i = 0; i < output.data.length; i += 2) {
      const magnitude = Math.hypot(amplitude.data[i]!, amplitude.data[i + 1]!);
      const real = phase.data[i]!;
      const imaginary = phase.data[i + 1]!;
      const donor = Math.hypot(real, imaginary);
      output.data[i] = donor > 0 ? magnitude * (real / donor) : magnitude;
      output.data[i + 1] = donor > 0 ? magnitude * (imaginary / donor) : 0;
    }
    this.toImage(output, "ideal");
  }

  public camera(image: ComplexField | Float32Array, output: ComplexField, scale: number): void {
    const intensity = image instanceof ComplexField ? image.intensity() : image;
    const { size } = output;
    const centre = size / 2;
    const at = (x: number, y: number) =>
      x >= 0 && x < size && y >= 0 && y < size ? Math.max(0, intensity[y * size + x]!) : 0;
    if (scale < 1) {
      this.minifyCamera(at, output, scale);
      return;
    }
    for (let y = 0; y < size; y++) {
      const sourceY = (y - centre) / scale + centre;
      const row = Math.floor(sourceY);
      const dy = sourceY - row;
      for (let x = 0; x < size; x++) {
        const sourceX = (x - centre) / scale + centre;
        const column = Math.floor(sourceX);
        const dx = sourceX - column;
        const top = (1 - dx) * at(column, row) + dx * at(column + 1, row);
        const bottom = (1 - dx) * at(column, row + 1) + dx * at(column + 1, row + 1);
        output.set(x, y, Math.sqrt((1 - dy) * top + dy * bottom));
      }
    }
  }

  private minifyCamera(at: (x: number, y: number) => number, output: ComplexField, scale: number): void {
    const { size } = output;
    const centre = size / 2;
    const halfFootprint = 0.5 / scale;
    const start = (edge: number) => Math.max(0, Math.floor(edge + 0.5));
    const end = (edge: number) => Math.min(size, Math.ceil(edge + 0.5));
    // Integrate the intensity of each source sample over its overlap with the camera pixel.
    for (let y = 0; y < size; y++) {
      const sourceY = (y - centre) / scale + centre;
      const top = sourceY - halfFootprint;
      const bottom = sourceY + halfFootprint;
      const firstRow = start(top);
      const rowEnd = end(bottom);
      for (let x = 0; x < size; x++) {
        const sourceX = (x - centre) / scale + centre;
        const left = sourceX - halfFootprint;
        const right = sourceX + halfFootprint;
        const firstCol = start(left);
        const colEnd = end(right);
        let total = 0;
        for (let row = firstRow; row < rowEnd; row++) {
          const height = Math.min(bottom, row + 0.5) - Math.max(top, row - 0.5);
          for (let col = firstCol; col < colEnd; col++) {
            const width = Math.min(right, col + 0.5) - Math.max(left, col - 0.5);
            total += at(col, row) * width * height;
          }
        }
        // Divide by the full footprint, including the dark area outside the source grid.
        output.set(x, y, Math.sqrt(total) * scale);
      }
    }
  }

  public read(_field: ComplexField): void {
    // CPU operations already fill the caller's arrays.
  }

  public readIntensity(_intensity: Float32Array): void {
    // CPU operations already fill the caller's arrays.
  }

  public readRow(field: ComplexField, crop: number): Float32Array {
    const start = 2 * (field.size * (field.size >> 1) + (field.size >> 1) - (crop >> 1));
    return field.data.slice(start, start + 2 * crop);
  }

  public readPower(field: ComplexField): () => number {
    const power = field.totalPower();
    return () => power;
  }

  public display(): undefined {
    return undefined;
  }

  public dispose(): void {
    this.intensitySpectrum = undefined;
    this.disposed = true;
  }

  private transformCentred(field: ComplexField, inverse: boolean): void {
    ifftshift(field);
    fft2d(field, inverse);
    fftshift(field);
  }

  private toImage(field: ComplexField, mode: ImagingMode): void {
    this.transformCentred(field, mode === "ideal");
    if (mode === "4f") {
      // The second lens also performs a forward FT. Two forward transforms
      // reverse both axes. Match the inverse's amplitude scale by dividing by N².
      const sampleCount = this.size * this.size;
      for (let i = 0; i < field.data.length; i++) {
        field.data[i] = field.data[i]! / sampleCount;
      }
    }
  }

  private checkActive(): void {
    if (this.disposed) {
      throw new Error("The Fourier engine has been disposed.");
    }
  }

  private checkFields(input: ComplexField, output: ComplexField): void {
    this.checkActive();
    if (input.size !== this.size || output.size !== this.size) {
      throw new RangeError("Fields must match the Fourier engine's size.");
    }
  }

  private checkTransmission(transmission: Float32Array): void {
    if (transmission.length !== 2 * this.size * this.size) {
      throw new RangeError("Transmission must match the complex field size.");
    }
  }
}
