import { DerivedProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { backendDescription } from "../../common/view/backendStatus.js";
import { describeMask } from "../../common/view/MaskEditorNode.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { SpatialFilteringModel } from "../model/SpatialFilteringModel.js";

export class SpatialFilteringScreenSummaryContent extends ScreenSummaryContent {
  public constructor(model: SpatialFilteringModel) {
    const manager = StringManager.getInstance();
    const a11y = manager.getSpatialFilteringA11yStrings();
    const objects = manager.getImagingObjectStrings();
    const filters = manager.getFilterStrings();
    const captions = manager.getFilterCaptionStrings();
    const details = DerivedProperty.deriveAny(
      [
        model.objectProperty,
        model.filterProperty,
        model.transmittedProperty,
        model.radiusProperty,
        model.innerRadiusProperty,
        model.slitWidthProperty,
        model.slitAngleProperty,
        a11y.radialCutoffStringProperty,
        a11y.bandCutoffStringProperty,
        a11y.slitCutoffStringProperty,
        ...Object.values(objects),
        ...Object.values(filters),
        ...Object.values(captions),
        a11y.currentDetailsStringProperty,
      ],
      () => {
        const filter = model.filterProperty.value;
        return StringUtils.fillIn(a11y.currentDetailsStringProperty.value, {
          object: objects[`${model.objectProperty.value}StringProperty`].value,
          filter: filters[`${filter}StringProperty`].value,
          power: toFixed(100 * model.transmittedProperty.value, 1),
          effect: captions[`${filter}StringProperty`].value,
          cutoff: describeMask(model.getMask()),
        });
      },
    );
    const backend = backendDescription(model);
    super({
      playAreaContent: a11y.screenSummary.playAreaStringProperty,
      controlAreaContent: a11y.screenSummary.controlAreaStringProperty,
      currentDetailsContent: [details, backend],
      interactionHintContent: a11y.screenSummary.interactionHintStringProperty,
    });
    const announceFilter = (filter: typeof model.filterProperty.value, previous: typeof model.filterProperty.value) => {
      this.addAccessibleContextResponse(
        StringUtils.fillIn(a11y.filterChangedStringProperty.value, {
          filter: filters[`${filter}StringProperty`].value,
          effect: captions[`${filter}StringProperty`].value,
        }),
      );
      if (filter === "phaseDot" || previous === "phaseDot") {
        this.addAccessibleContextResponse(
          filter === "phaseDot" ? a11y.phaseContrastOnStringProperty : a11y.phaseContrastOffStringProperty,
          "queue",
        );
      }
    };
    model.filterProperty.lazyLink(announceFilter);
    this.disposeEmitter.addListener(() => {
      model.filterProperty.unlink(announceFilter);
      details.dispose();
      backend.dispose();
    });
  }
}
