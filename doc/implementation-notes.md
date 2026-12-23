# Fourier Optics — Implementation Notes

Notes for maintainers. The four screen models own optical parameters and sampled inputs. The views schedule computation, render fields through `FieldImageNode`, and expose accessible controls and summaries. Numerical conventions and units are documented in [model.md](model.md).

## Architecture

Screens live in four concept-named folders under `src/`:

- `src/spatial-frequencies/` — `SpatialFrequenciesScreen`, `SpatialFrequenciesModel`, `SpatialFrequenciesScreenView`
- `src/fourier-transform/` — `FourierTransformScreen`, `FourierTransformModel`, `FourierTransformScreenView`
- `src/spatial-filtering/` — `SpatialFilteringScreen`, `SpatialFilteringModel`, `SpatialFilteringScreenView`
- `src/four-f-optical-system/` — `FourFOpticalSystemScreen`, `FourFOpticalSystemModel`, `FourFOpticalSystemScreenView`

Shared optical code sits in `src/common/model/` (pure math: `ComplexField.ts`, `fft2d.ts`, `apertures.ts`, `imagingObjects.ts`, `masks.ts`, `opticalSystem.ts`), backend contracts and solvers in `src/common/fourier/` (`FourierEngine.ts`, `FourierScreenModel.ts`, `createFourierEngine.ts`, `shouldDemoteGpu.ts`, `cpu/`, `gpu/`), and shared UI helpers in `src/common/view/` (`FieldImageNode.ts`, `FrameRecomputeScheduler.ts`, `LensSchematicNode.ts`, `MaskEditorNode.ts`, `spectrumZoom.ts`, `spectralColor.ts`). Constants and profile colours live in `src/FourierOpticsConstants.ts` and `src/FourierOpticsColors.ts`.

## Key design decisions

- **Backend-neutral operations.** Screen models describe work as `FourierOperations` inside a
  `FourierEngine.submit(encode)` callback and never touch WGSL or buffers. `CpuFourierEngine` is the
  reference implementation; `WebGpuFourierEngine` must match it (checked in Chromium by
  `tests/browser/webgpu.spec.ts`). A new optical operation needs both.
- **Latest revision wins.** `FrameRecomputeScheduler` keeps one submission in flight per screen and
  paints only a result whose revision is still current, so a slow GPU readback can never overwrite
  a newer frame.
- **Automatic mode protects slow machines.** Fallback adapters are skipped, and a median above
  30 ms over the first eight GPU submissions (`shouldDemoteGpu.ts`) demotes every screen to the
  256² CPU engine. Explicit `?backend=gpu` bypasses both guards so GPU problems stay reproducible.
- **Field of view per screen.** Spatial Filtering scales its objects by N/256
  (`imagingObjects.ts`) so a mask in bins means the same thing on every grid; the 4f screen keeps
  the 10 µm pitch so a larger grid widens the field. Painted masks are stored in normalized
  frequency coordinates so they survive grid changes.
- **Whole-cycle gratings.** Spatial Frequencies rounds each period and angle so the grating fills
  exactly one conjugate pair of bins; the readouts show the rounded values rather than the slider
  values.
- **Computed colours.** `spectralColor.ts` and `FieldImageNode.ts` compute wavelength tints, phase
  hues and brightness from the field; only UI chrome uses `FourierOpticsColors.ts`.

## Preferences and query parameters

`src/preferences/` (`FourierOpticsPreferencesModel.ts`, `FourierOpticsPreferencesNode.ts`, `fourierOpticsQueryParameters.ts`) exposes runtime backend and grid-resolution preferences initialized from startup query parameters:

- `?backend=auto|cpu|gpu` — defaults to `auto`. Explicit `cpu` skips WebGPU acquisition in `src/main.ts`.
- `?resolution=256|512|1024` — overrides the default grid (`256²` CPU or `512²` GPU); CPU is capped at `512²`.
- `?timing` — logs warm-frame timings (see below).

## Engines and frames

`FourierEngine.submit(encode)` gives a synchronous callback access to `FourierOperations`. The CPU runs the reference algorithms inline and returns the callback's value immediately. The GPU encodes a command stream and resolves with the callback's value after requested readbacks complete. Output fields may feed later operations in the same submission. GPU callers request numerical readback explicitly.

The GPU uses radix-2 Stockham autosort in interleaved f32 storage buffers. It dispatches once per stage on each axis, alternates between two work buffers, and caches twiddles per engine and transform size. A checkerboard sign before and after each centred transform implements the CPU's two shifts on an even square grid. The forward exponent is negative. Ideal inversion uses the positive exponent and 1/N² scaling. Two-lens imaging uses the negative exponent on both transforms and scales the second by 1/N². Propagation uses the same sampled angular-spectrum transfer as the CPU.

Complex masks, phase swaps, camera resampling, peak reduction, and intensity, log, and phase-hue mapping run on the GPU. A reusable staging buffer maps once per frame. The live screens request packed RGBA8 tiles, one complex spectrum row for the diffraction profile, and one scalar for the transmitted power readout.

`FrameRecomputeScheduler` allows one pending submission per screen. Changes increment a revision and coalesce until the next available step. A completed frame's paint callback runs only if its revision is current. During a rebuild the previous painted image stays in place until the new backend finishes a frame. Backend or grid changes dispose the old engine and its buffers. The models replace sampled field sets on the next access at the new grid size. Painted masks keep their strokes in normalized frequency coordinates across grid changes.

Automatic mode requests the default adapter and skips device creation when the adapter identifies itself as a fallback. Explicit GPU can use that adapter. Startup checks shader diagnostics and creates each pipeline before launch. Once an Automatic GPU screen completes eight submissions, the screen model tests their median elapsed time, including readback. Above 30 ms, a shared preference flag switches all screens in Automatic to the 256² CPU default even if a larger grid was requested. Explicit GPU bypasses that timing check. Device loss and runtime GPU errors also trigger CPU fallback, and choosing a GPU backend again in Preferences requests a new device. The badge shows the effective backend and resolution. A single dismissible notice explains the fallback for that session.

## Layout and image scaling

`layoutScreen()` centers each screen's content between the fallback notice and the badge, and repeats when either changes size. It shrinks content that does not fit. `tests/browser/cpu-fallback.spec.ts` checks the panels of every screen in each locale.

`SampleCanvas` draws the sampled images. When a crop has more samples than the screen has pixels, spectra and masks keep the strongest sample in each pixel, so a one-bin peak cannot vanish. Object and camera images average their light.

## Incoherent transfer function

`incoherentTransfer()` in `opticalSystem.ts` evaluates the transfer function of a continuous circular pupil on the grid's bins, and `filterIntensity()` applies it in either engine. With defocus it tabulates the radial profile finely enough to follow its oscillations, then interpolates. The 4f model keeps the result until the grid, iris diameter, wavelength, first focal length or defocus changes. Magnification matters only when there is defocus.

## Spectrum zoom and measurement

Screen 2 sets the requested focal-plane span in mm. The control is limited to the physical
span supported by the current wavelength, focal length and fixed pitch. Fit pattern estimates
the diffraction extent from the current aperture dimensions and lens mapping. It targets the
fifth Airy minimum for a circle and uses characteristic widths or grating orders for the other
shapes. The displayed crop is rounded to even bins. The centreline profile and focal scale bar
use that crop, and the aperture view has its own µm scale. Focal image interpolation smooths the
display between samples.

Screens 3 and 4 offer ×1, ×2, ×4, ×8, ×16 and ×32 centred crops. Object and preset choices set an
initial zoom. Adjustable masks start at a wider view to keep their handles in reach. The raster,
overlays, iris outline and input coordinates share the same even-bin crop and half-pixel centring.
The weak phase object uses a diverging palette centred on neutral grey at zero phase. Its legend
spans ±0.3 rad, and the view colours the CPU-resident object raster on either backend.

`?timing` logs median completed-frame time after the first frame, including display conversion, GPU readback and canvas update. It uses up to 60 recent samples per screen, backend, grid and illumination mode. Spatial Filtering uses coherent illumination. The 4f screen supports both coherent and incoherent measurements.

## Accessibility

Each screen has a live `ScreenSummaryContent` and its own keyboard help built from
`opticsKeyboardHelp()` (`OpticsKeyboardHelp.ts`). Draggable targets (frequency handles, mask and
iris handles, the brush) use Scenery keyboard drag listeners via `OpticsDragHandle.ts`, and the
brush stamp shares its key binding with the help dialog. Every target announces its new value
at the end of a move, and the brush announces each stamp; filter changes, phase-contrast state and crossings of the finest bar
cutoff queue contextual responses.

## Disposal and testing

Each screen model extends `FourierScreenModel`, whose `dispose()` disposes the active `FourierEngine`, its derived `sizeProperty`, and the shared preference multilink. `tests/memory-leak.test.ts` checks disposal and garbage collection of `CpuFourierEngine`, `FieldImageNode`, `SampleCanvas`, `FrameRecomputeScheduler`, `FrequencyHandleNode`, all four screen models, and subtree cleanup for `LensSchematicNode`, `MaskEditorNode`, and the screen summaries. Because Vitest (`happy-dom`) cannot provide a `GPUDevice`, WebGPU parity and CPU fallback are exercised in Chromium via `npm run test:browser` (`playwright.browser.config.ts`, `tests/browser/webgpu.spec.ts`, `tests/browser/cpu-fallback.spec.ts`).

Unit tests mirror `src/`: the CPU engine (`tests/common/fourier/cpu/`), device recovery
(`tests/common/fourier/gpu/`), backend selection and GPU demotion (`tests/common/fourier/`), FFT conventions and rasterization
(`tests/common/model/`), the scheduler and spectrum zoom (`tests/common/view/`), and one model test
per screen folder. Fuzz (`npm run test:fuzz:quick`) and the soak suites (`npm run test:soak`) run as
in the rest of the fleet.
