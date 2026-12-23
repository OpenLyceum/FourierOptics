import { DerivedProperty, Multilink, PatternStringProperty } from "scenerystack/axon";
import { Range, toFixed } from "scenerystack/dot";
import { HBox, LinearGradient, Node, Rectangle, RichText, VBox } from "scenerystack/scenery";
import { PhetFont, ResetAllButton } from "scenerystack/scenery-phet";
import { ScreenView, type ScreenViewOptions } from "scenerystack/sim";
import { FLAT_RESET_ALL_BUTTON_OPTIONS } from "../../common/FourierOpticsButtonOptions.js";
import { FourierOpticsPanel } from "../../common/FourierOpticsPanel.js";
import { FILTER_OBJECTS } from "../../common/model/imagingObjects.js";
import { evenCrop } from "../../common/model/opticalSystem.js";
import { backendStatus } from "../../common/view/backendStatus.js";
import { checkbox, combo, heading, label, numberControl, zoomControl } from "../../common/view/controls.js";
import { FieldImageNode } from "../../common/view/FieldImageNode.js";
import { FrameRecomputeScheduler } from "../../common/view/FrameRecomputeScheduler.js";
import { MaskEditorNode } from "../../common/view/MaskEditorNode.js";
import { layoutScreen } from "../../common/view/screenLayout.js";
import Colors from "../../FourierOpticsColors.js";
import {
  EXPOSURE_DB,
  FILTER_PARAMETERS,
  IMAGING_LAYOUT as I,
  OPTICS_LAYOUT as L,
  SCREEN_VIEW_MARGIN,
} from "../../FourierOpticsConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import { FILTER_KINDS, FILTER_PRESETS, type SpatialFilteringModel } from "../model/SpatialFilteringModel.js";
import { SpatialFilteringScreenSummaryContent } from "./SpatialFilteringScreenSummaryContent.js";

/** Matches the row of three image panels, so the controls stay put when the filter changes. */
const CONTROLS_MIN_WIDTH = 3 * I.fieldSize + 2 * L.gap;

export class SpatialFilteringScreenView extends ScreenView {
  private readonly scheduler: FrameRecomputeScheduler;

  public constructor(model: SpatialFilteringModel, options: ScreenViewOptions) {
    super({ screenSummaryContent: new SpatialFilteringScreenSummaryContent(model), ...options });
    const manager = StringManager.getInstance();
    const strings = manager.getFilteringStrings();
    const common = manager.getCommonStrings();
    const objectNames = manager.getImagingObjectStrings();
    const filterNames = manager.getFilterStrings();
    const presetNames = manager.getFilterPresetStrings();
    const captions = manager.getFilterCaptionStrings();
    const transform = manager.getTransformStrings();

    const object = new FieldImageNode(I.fieldSize);
    const spectrum = new FieldImageNode(I.fieldSize, "peak");
    const result = new FieldImageNode(I.fieldSize);
    const editor = new MaskEditorNode(I.fieldSize, I.filterBins, model.size, {
      radiusProperty: model.radiusProperty,
      innerRadiusProperty: model.innerRadiusProperty,
      slitWidthProperty: model.slitWidthProperty,
      slitAngleProperty: model.slitAngleProperty,
      brushRadiusProperty: model.brushRadiusProperty,
      eraseProperty: model.eraseProperty,
      getMask: () => model.getMask(),
      paint: (point, previous) => model.paint(point.x, point.y, previous.x, previous.y),
    });

    const popup = new Node();
    const preset = combo(
      strings.presetStringProperty,
      model.presetProperty,
      FILTER_PRESETS.map((value) => ({ value, name: presetNames[`${value}StringProperty`] })),
      popup,
    );
    const objectChoice = combo(
      common.objectStringProperty,
      model.objectProperty,
      FILTER_OBJECTS.map((value) => ({ value, name: objectNames[`${value}StringProperty`] })),
      popup,
    );
    const filter = combo(
      strings.filterStringProperty,
      model.filterProperty,
      FILTER_KINDS.map((value) => ({ value, name: filterNames[`${value}StringProperty`] })),
      popup,
    );
    const display = new VBox({
      align: "left",
      spacing: L.smallGap,
      children: [
        checkbox(strings.logStringProperty, model.logProperty),
        checkbox(transform.phaseStringProperty, model.phaseProperty),
        zoomControl(model.zoomProperty),
      ],
    });
    const brush = new VBox({
      align: "left",
      spacing: L.smallGap,
      children: [
        checkbox(strings.eraseStringProperty, model.eraseProperty),
        numberControl(strings.brushRadiusStringProperty, model.brushRadiusProperty),
      ],
    });
    const innerRadiusLimits = model.innerRadiusProperty.range;
    const innerRadiusRangeProperty = new DerivedProperty(
      [model.filterProperty, model.radiusProperty],
      (kind, radius) =>
        kind === "bandPass"
          ? new Range(innerRadiusLimits.min, innerRadiusLimits.constrainValue(radius - 1))
          : innerRadiusLimits,
    );
    const outerRadius = numberControl(strings.outerRadiusStringProperty, model.radiusProperty, 0.1);
    const innerRadius = numberControl(
      strings.innerRadiusStringProperty,
      model.innerRadiusProperty,
      0.1,
      common.sliderHelpStringProperty,
      innerRadiusRangeProperty,
    );
    const slitWidth = numberControl(strings.slitWidthStringProperty, model.slitWidthProperty, 0.1);
    const slitAngle = numberControl(strings.slitAngleStringProperty, model.slitAngleProperty);
    const tools = new HBox({
      spacing: L.gap * 2,
      align: "top",
      children: [display, outerRadius, innerRadius, slitWidth, slitAngle, brush],
    });
    const controls = new FourierOpticsPanel(
      new VBox({
        align: "left",
        spacing: L.gap,
        children: [new HBox({ spacing: L.gap * 2, align: "top", children: [preset, objectChoice, filter] }), tools],
      }),
      { minWidth: CONTROLS_MIN_WIDTH, align: "left" },
    );

    const captionProperty = DerivedProperty.deriveAny(
      [model.filterProperty, ...Object.values(captions)],
      () => captions[`${model.filterProperty.value}StringProperty`].value,
    );
    const powerProperty = new DerivedProperty([model.transmittedProperty], (fraction) => toFixed(fraction * 100, 1));
    const powerLabelProperty = new PatternStringProperty(strings.powerStringProperty, { power: powerProperty });
    const objectHeadingProperty = new DerivedProperty(
      [model.objectProperty, common.objectStringProperty, strings.phaseObjectStringProperty],
      (kind, normal, phase) => (kind === "phaseCells" ? phase : normal),
    );
    const phaseScaleProperty = new PatternStringProperty(strings.phaseScaleStringProperty, {
      limit: FILTER_PARAMETERS.phaseCellLimit,
    });
    const phaseLegend = new VBox({
      spacing: L.smallGap / 2,
      children: [
        new Rectangle(0, 0, L.scaleBarWidth, L.smallGap, {
          fill: new LinearGradient(0, 0, L.scaleBarWidth, 0)
            .addColorStop(0, Colors.negativePhaseColorProperty)
            .addColorStop(0.5, Colors.zeroPhaseColorProperty)
            .addColorStop(1, Colors.positivePhaseColorProperty),
        }),
        label(phaseScaleProperty, { tagName: "p" }),
      ],
    });
    const panels = new HBox({
      align: "top",
      spacing: L.gap,
      children: [
        imagePanel(objectHeadingProperty, object, phaseLegend),
        imagePanel(strings.fourierPlaneStringProperty, new Node({ children: [spectrum, editor] })),
        imagePanel(
          strings.reconstructedStringProperty,
          result,
          new VBox({
            spacing: L.smallGap,
            children: [
              new RichText(captionProperty, {
                lineWrap: I.fieldSize,
                font: new PhetFont(L.labelFontSize),
                fill: Colors.textColorProperty,
              }),
              label(powerLabelProperty, { maxWidth: I.fieldSize }),
            ],
          }),
        ),
      ],
    });
    const body = new VBox({
      spacing: L.gap,
      children: [panels, controls],
    });
    const reset = new ResetAllButton({
      ...FLAT_RESET_ALL_BUTTON_OPTIONS,
      accessibleHelpText: manager.getCommonStrings().resetHelpStringProperty,
      right: this.layoutBounds.maxX - SCREEN_VIEW_MARGIN,
      bottom: this.layoutBounds.maxY - SCREEN_VIEW_MARGIN,
      listener: () => {
        this.interruptSubtreeInput();
        model.reset();
        editor.reset();
      },
    });
    const status = backendStatus(model);
    const content = new Node({
      children: [body, reset, popup, status.node],
      pdomOrder: [status.node, controls, editor, reset],
    });
    this.addChild(content);
    layoutScreen(body, status, this.layoutBounds);

    const displayLink = Multilink.lazyMultilinkAny([model.logProperty, model.phaseProperty, model.zoomProperty], () =>
      model.inputsChangedEmitter.emit(),
    );
    const updateFilterControls = (kind: typeof model.filterProperty.value) => {
      outerRadius.visible = kind === "lowPass" || kind === "highPass" || kind === "bandPass";
      innerRadius.visible = kind === "bandPass";
      slitWidth.visible = slitAngle.visible = kind === "verticalSlit" || kind === "horizontalSlit";
      brush.visible = kind === "painted";
    };
    model.filterProperty.link(updateFilterControls);
    const updateLegend = (kind: typeof model.objectProperty.value) => {
      phaseLegend.visible = kind === "phaseCells";
    };
    model.objectProperty.link(updateLegend);
    this.scheduler = new FrameRecomputeScheduler(
      model.inputsChangedEmitter,
      () =>
        model.submit((ops) => {
          const transmission = model.recompute(ops, true);
          const readout = model.capturePower(ops);
          // Objects keep one field of view on every grid, so their spectra and the
          // bin-sized masks occupy the same bins at any resolution.
          const crop = evenCrop(I.filterBins / model.zoomProperty.value, model.size);
          const mode = model.phaseProperty.value ? "phase" : model.logProperty.value ? "log" : "intensity";
          const phaseCells = model.objectProperty.value === "phaseCells";
          const paintObject = phaseCells
            ? () => object.paintObjectPhase(model.object, FILTER_PARAMETERS.phaseCellLimit)
            : object.capture(ops, model.object, "intensity");
          const exposure = phaseCells ? FILTER_PARAMETERS.phaseCellExposureDb : EXPOSURE_DB.default;
          const paintSpectrum = spectrum.capture(ops, model.spectrum, mode, crop, exposure);
          const paintResult = result.capture(ops, model.reconstructed, "intensity");
          const mask = model.getMask();
          const size = model.size;
          return () => {
            readout();
            paintObject();
            paintSpectrum();
            editor.update(mask, transmission, crop, size);
            paintResult();
          };
        }),
      model.preferences?.timing
        ? () => `screen3 ${model.engineInfoProperty.value.backend} ${model.size} coherent`
        : undefined,
    );
    content.disposeEmitter.addListener(() => {
      this.scheduler.dispose();
      model.filterProperty.unlink(updateFilterControls);
      displayLink.dispose();
      model.objectProperty.unlink(updateLegend);
      phaseScaleProperty.dispose();
      objectHeadingProperty.dispose();
      powerLabelProperty.dispose();
      powerProperty.dispose();
      captionProperty.dispose();
    });
    innerRadius.disposeEmitter.addListener(() => innerRadiusRangeProperty.dispose());
  }

  public override step(_dt: number): void {
    this.scheduler.step();
  }
}

function imagePanel(name: Parameters<typeof heading>[0], image: Node, details?: Node): FourierOpticsPanel {
  return new FourierOpticsPanel(
    new VBox({
      spacing: L.smallGap,
      children: [heading(name, I.fieldSize), image, ...(details ? [details] : [])],
    }),
  );
}
