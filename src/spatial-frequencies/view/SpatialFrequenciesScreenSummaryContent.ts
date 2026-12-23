import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { backendDescription } from "../../common/view/backendStatus.js";
import { zoomCrop } from "../../common/view/spectrumZoom.js";
import { GRATING_PARAMETERS, OPTICS_LAYOUT as L } from "../../FourierOpticsConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { SpatialFrequenciesModel } from "../model/SpatialFrequenciesModel.js";

const RADIANS_PER_DEGREE = Math.PI / 180;
const manager = StringManager.getInstance();
const strings = manager.getSpatialStrings();
const a11y = manager.getSpatialFrequenciesA11yStrings();

export function createGratingReadout(
  model: SpatialFrequenciesModel,
  grating: SpatialFrequenciesModel["gratings"][number],
  nameProperty: TReadOnlyProperty<string>,
) {
  // Reports the grating on the grid, which is rounded to whole cycles across the field.
  return DerivedProperty.deriveAny(
    [nameProperty, strings.readoutStringProperty, grating.periodProperty, grating.angleProperty, model.sizeProperty],
    () => {
      const { period, angle } = model.getEffectiveSpec(grating);
      return StringUtils.fillIn(strings.readoutStringProperty.value, {
        name: nameProperty.value,
        period: toFixed(period, 2),
        frequency: toFixed(1 / period, 3),
        angle: toFixed(angle / RADIANS_PER_DEGREE, 1),
      });
    },
  );
}

/** Explains how the contrasts were scaled. Empty when they are drawn as set. */
export function createContrastNote(model: SpatialFrequenciesModel) {
  return new DerivedProperty([model.contrastScaleProperty, strings.contrastNoteStringProperty], (scale, pattern) =>
    scale < 1 ? StringUtils.fillIn(pattern, { scale: toFixed(scale, 2) }) : "",
  );
}

export class SpatialFrequenciesScreenSummaryContent extends ScreenSummaryContent {
  public constructor(model: SpatialFrequenciesModel, readouts: readonly TReadOnlyProperty<string>[]) {
    const contrastNote = createContrastNote(model);
    const detailsProperty = DerivedProperty.deriveAny(
      [
        ...readouts,
        ...model.gratings.map((grating) => grating.enabledProperty),
        model.barsProperty,
        model.sizeProperty,
        contrastNote,
        a11y.currentDetailsStringProperty,
        a11y.barsDetailsStringProperty,
      ],
      () => {
        if (model.barsProperty.value) {
          return StringUtils.fillIn(a11y.barsDetailsStringProperty.value, { period: GRATING_PARAMETERS.barPeriod });
        }
        const active = readouts.filter((_, index) => model.gratings[index]?.enabledProperty.value);
        const details = StringUtils.fillIn(a11y.currentDetailsStringProperty.value, {
          count: active.length,
          readouts: active.map((readout) => `${readout.value}.`).join(" "),
          limit: toFixed((model.frequencyStep * zoomCrop(L.spectrumBins, 1, model.size)) / 2, 3),
        });
        return contrastNote.value ? `${details} ${contrastNote.value}` : details;
      },
    );
    const backend = backendDescription(model);
    super({
      playAreaContent: a11y.screenSummary.playAreaStringProperty,
      controlAreaContent: a11y.screenSummary.controlAreaStringProperty,
      currentDetailsContent: [detailsProperty, backend],
      interactionHintContent: a11y.screenSummary.interactionHintStringProperty,
    });
    this.disposeEmitter.addListener(() => {
      detailsProperty.dispose();
      contrastNote.dispose();
      backend.dispose();
    });
  }
}
