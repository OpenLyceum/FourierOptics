# Fourier Optics — Model

The physics and numerics behind Fourier Optics, for educators. Architecture and code notes for
developers are in [implementation-notes.md](implementation-notes.md). Section names below refer to
QuadriviumPress's *Optics* textbook, Chapters 7 and 9.

## Overview

The model samples a monochromatic scalar field $U$ on a periodic square grid. Each sample stores a
complex amplitude, and the measured intensity is $I=|U|^2$. The discrete power is $\sum |U|^2$;
multiply by the sample area for an area-weighted sum. Four screens apply that field to the
Fourier-optics experiments of the textbook:

- **Spatial Frequencies** — compose up to three sinusoidal gratings (period 4–64 samples, angle,
  contrast) or inspect the bar preset (32-sample period) and its first seven odd harmonics. Students
  see each grating as one conjugate pair of spectrum bins.
- **Fourier Transform** — choose a slit, double slit, rectangle, circle, annulus, grating, cross or
  letter F aperture with dimensions in µm and read the focal-plane pattern and its centreline
  profile; or exchange the Fourier phases of two objects to show that phase carries the shape.
- **Spatial Filtering** — apply, edit or paint a Fourier-plane mask (low-, high- and band-pass,
  vertical or horizontal slit, DC block, phase dot) to a letter F, grating, mesh, letter-on-mesh,
  weak phase cells or sinusoids. Presets reproduce the Abbe–Porter experiment, dark field, phase
  contrast and edge enhancement.
- **4f Optical System** — two lenses, an iris and a camera image a letter F, grating, mesh or
  resolution target (periods 32, 16 and 8 samples) under coherent or incoherent light, with
  defocus. Students compare the coherent cutoff with the incoherent one.

## Sampling and transforms

Fields use row-major interleaved Float32Array samples in real, imaginary order. The grid size $N$ is a power of two. The model accepts 64–1024; the Preferences offer 256², 512²
and 1024² (256² by default on the CPU, 512² on WebGPU, with the CPU capped at 512²). Both object and Fourier grids place their origin at index $(N/2,N/2)$. The $x$ axis points right and $y$ points down through the rows. Positive angles turn from $+x$ toward $+y$.

The raw forward FFT uses $e^{-2\pi i(k_xx+k_yy)/N}$ with unit scale. The inverse has the positive exponent and divides by $N^2$ in 2D. The engine applies ifftshift before a raw transform and fftshift after it. DC is therefore at the centre, a positive complex tilt appears at positive frequency, and the Nyquist bin occupies the negative edge on each axis.

The numerical rasterizer takes lengths in samples. On the Fourier Transform screen, the aperture controls specify lengths in µm, which the model divides by the fixed 10 µm sample pitch. Increasing $N$ adds surrounding grid area for finite apertures and reduces the frequency-bin spacing while preserving aperture size. Slits and gratings that extend across the periodic grid keep their widths or periods. Hard aperture edges average complex transmission over a 4×4 subpixel grid. A phase disk transmits $e^{i\varphi}$ inside and 1 outside. Smooth gratings are sampled at grid points as $b[1+\sum_j c_j\cos(2\pi(x\cos\theta_j+y\sin\theta_j)/p_j+\phi_j)]$ with up to three terms. When the contrasts $c_j$ add up to more than 1, all are divided by their sum so the transmission stays between 0 and 1, as for any passive object. Spatial Frequencies gratings are rounded to whole cycles across the grid, so each fills exactly one conjugate pair of bins without spectral leakage; the readouts report the rounded period and angle. The Fourier Transform grating is rounded the same way, so each diffraction order fills one bin and the first order of the 50% grating has about $(2/\pi)^2=0.405$ of the central intensity at every period. Averaging over 10 µm samples lowers that ratio for periods of only a few samples. On the Spatial Filtering screen every object length, including the phase cells, scales by $N/256$, so all grids show the same field of view and each object feature stays at the same Fourier bin. The 4f screen instead keeps the fixed 10 µm pitch, so larger grids widen its field of view. Fourier mask radii and slit widths are measured in bins. Masks are sampled at bin centres, and composed masks multiply their complex transmissions. A slit angle points along its normal.

## Physical scales

| Quantity | API unit | Default | Suggested control range |
|---|---|---:|---:|
| Grid size $N$ | Samples per side | 256 (CPU) / 512 (GPU) | 256, 512, 1024 |
| Grid pitch $\Delta x$ | µm | 10 | Fixed in the simulation |
| Wavelength $\lambda$ | nm | 550 | 380–750 |
| Focal lengths $f_1, f_2$ | mm | 100 each | 25–250 |
| Iris diameter $D$ | mm | 2 | 0–10 |
| Propagation distance $\Delta z$ | mm | 0 | Signed (4f defocus: −15 to 15) |
| Spectrum exposure | dB of log range | 50 | 10–100 (phase-cell objects 74) |

Spatial frequency is measured in cycles/µm, with bin spacing $\Delta\nu=1/(N\Delta x)$. With wavelength converted to µm, $x_f=\lambda f\nu$ gives the focal-plane coordinate in mm. The displayed focal span is the crop width in bins multiplied by $\lambda f\Delta\nu$. Its maximum is the full sampled span $\lambda f/\Delta x$. The default circle has a radius of 180 µm. At 550 nm and 100 mm focal length, about five Airy minima fit along the radius of the 1.65 mm default view. The pupil radius in bins is $\nu_c/\Delta\nu$, where $\nu_c=D/(2\lambda f_1)$ is the object-side coherent cutoff. The limiting coherent period is $1/\nu_c$, and the incoherent cutoff is $2\nu_c$.

## Propagation and imaging

- **Chapter 7, Angular Spectrum Method.** Propagation multiplies the spectrum by $H=\exp[i2\pi\Delta z\sqrt{\lambda^{-2}-\nu_x^2-\nu_y^2}]$ using µm throughout the phase. Evanescent bins are zeroed for either sign of distance. Propagating bins recover their original phase after an equal reverse step.
- **Chapter 7, Fourier Optics.** A lens maps the complex transform to its focal plane. The on-axis-normalized rectangle amplitude is $\operatorname{sinc}(a\nu_x)\operatorname{sinc}(b\nu_y)$, with $\operatorname{sinc}(s)=\sin(\pi s)/(\pi s)$. A circular opening of diameter $d$ gives $2J_1(u)/u$ with $u=\pi d\lvert\boldsymbol{\nu}\rvert$, producing the first dark ring at $1.22\lambda f/d$.
- **Chapter 7, Imaging by a lens.** Incoherent imaging filters the object's intensity spectrum by the normalized pupil autocorrelation $C(\boldsymbol\nu)=\int P(\boldsymbol\nu'+\boldsymbol\nu)P^*(\boldsymbol\nu')\,d^2\nu'/\int\lvert P\rvert^2d^2\nu'$. It is evaluated for a continuous circular pupil rather than from pupil bins, so an iris wider than the grid's frequency band keeps its full effect. In focus, $C=\frac{2}{\pi}\left(\arccos s-s\sqrt{1-s^2}\right)$ with $s=\nu/2\nu_c$. Defocus adds the paraxial phase $\pi\lambda\Delta z\,\nu^2/M^2$ to the pupil, and the overlap is integrated numerically. Values below about 0.001 at strong defocus are set to zero. A closed pupil yields zero output. The image is the real part of the discrete result. Practical resolution is also limited by Nyquist sampling.
- **Chapter 7, Spatial Light Modulators and Optical Fourier Filtering.** In ideal filtering, the masked spectrum goes through the inverse FFT. In 4f mode lens 2 performs another forward FFT, so an open pupil yields $U(-x,-y)$ with periodic indices. The second forward FFT is divided by $N^2$ to match ideal-filter amplitude. Signed magnification is $-f_2/f_1$. The returned array already includes the inversion, with physical image spacing $\lvert f_2/f_1\rvert\Delta x$. The camera samples that image at the object-side pitch. For $\lvert M\rvert\ge1$ it interpolates intensity bilinearly. For $\lvert M\rvert<1$ each camera pixel averages intensity over the image cells its footprint covers, as a sensor pixel integrates, so detail finer than a pixel loses contrast instead of aliasing into false bars.
- **Chapter 9, Phase Contrast Microscope.** Seven transparent cells model a weak phase object $U\approx1+i\varphi$. Their elliptical semiaxes range from 4 to 14 samples at 256², and their phase shifts range from −0.18 to +0.30 rad. Like the other Spatial Filtering objects, the cells scale with grid size to preserve the field of view. The phase dot shifts only the central Fourier bin by $+\pi/2$, yielding intensity contrast of approximately $2\varphi$ relative to the surrounding medium. The dark-field preset blocks that same bin, removing the mean field so the cells appear bright on a dark background.

## Simplifications and assumptions

- **Scalar, monochromatic, paraxial.** No polarization; one wavelength at a time; lenses are ideal
  Fourier transformers. Absolute lens phase and throughput factors are omitted.
- **Fully coherent or fully incoherent.** The 4f screen switches between the two limits; partial
  coherence is not modelled.
- **Finite, periodic sampling.** The grid clips the representable frequency band at Nyquist and
  makes object-plane convolutions circular, so features near the edge wrap around. Hard edges are
  anti-aliased by 4×4 subpixel averaging; smooth gratings are point sampled.
- **Weak-phase approximation.** The phase cells use phases of at most ±0.3 rad, so phase contrast
  gives intensity ≈ 1 ± 2φ rather than the full nonlinear response.
- **Camera model.** The camera samples intensity only, at the object-side pitch, with no noise or
  dynamic-range limit beyond the display exposure.

## References

- QuadriviumPress, *Optics* — Chapter 7 (Fourier optics, angular spectrum method, imaging by a
  lens, spatial light modulators and optical Fourier filtering) and Chapter 9 (phase contrast
  microscope).
- J. W. Goodman, *Introduction to Fourier Optics*, 4th ed. — coherent and incoherent transfer
  functions, the 4f system and the Abbe–Porter experiment.
