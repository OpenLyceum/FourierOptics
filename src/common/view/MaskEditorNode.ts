import type { BooleanProperty, NumberProperty } from "scenerystack/axon";
import { Bounds2, clamp, toFixed, Vector2 } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import { type ModelViewTransform2, StringUtils } from "scenerystack/phetcommon";
import {
  CanvasNode,
  Circle,
  DragListener,
  HotkeyData,
  InteractiveHighlighting,
  KeyboardDragListener,
  KeyboardListener,
  Node,
  Path,
  Rectangle,
} from "scenerystack/scenery";
import Colors from "../../FourierOpticsColors.js";
import { IMAGING_LAYOUT as I, OPTICS_LAYOUT as L } from "../../FourierOpticsConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { MaskSpec } from "../model/masks.js";
import { DRAGGABLE_OPTIONS } from "./draggableOptions.js";
import { OpticsDragHandle } from "./OpticsDragHandle.js";
import { SampleCanvas } from "./SampleCanvas.js";
import { spectrumTransform } from "./spectrumZoom.js";

const a11y = StringManager.getInstance().getSpatialFilteringA11yStrings();
export const BRUSH_STAMP_HOTKEY = new HotkeyData({
  keys: ["space", "enter"],
  repoName: "fourier-optics",
  keyboardHelpDialogLabelStringProperty: a11y.stampStringProperty,
  keyboardHelpDialogPDOMLabelStringProperty: a11y.brushHelpStringProperty,
});

type MaskEditing = {
  radiusProperty: NumberProperty;
  innerRadiusProperty: NumberProperty;
  slitWidthProperty: NumberProperty;
  slitAngleProperty: NumberProperty;
  brushRadiusProperty: NumberProperty;
  eraseProperty: BooleanProperty;
  getMask: () => MaskSpec;
  paint: (point: Vector2, previous: Vector2) => void;
};

/** The size and orientation of an adjustable mask, for screen readers. Empty for other masks. */
export function describeMask(mask: MaskSpec): string {
  switch (mask.kind) {
    case "bandPass":
      return StringUtils.fillIn(a11y.bandCutoffStringProperty.value, {
        inner: toFixed(mask.inner, 1),
        outer: toFixed(mask.outer, 1),
      });
    case "slit":
      return StringUtils.fillIn(a11y.slitCutoffStringProperty.value, {
        width: toFixed(mask.width, 1),
        angle: toFixed((mask.angle * 180) / Math.PI, 1),
      });
    case "lowPass":
    case "highPass":
      return StringUtils.fillIn(a11y.radialCutoffStringProperty.value, { radius: toFixed(mask.radius, 1) });
    default:
      return "";
  }
}

/** Shares FieldImageNode's centered crop and half-pixel bin-center convention. */
export class MaskEditorNode extends Node {
  private readonly shade: MaskShade;
  private readonly outline: Path;
  private binTransform: ModelViewTransform2;
  private readonly drawSize: number;
  private refreshBrush: (() => void) | undefined;
  private readonly updateHandles: ((spec: MaskSpec) => void) | undefined;
  private resetCursor: (() => void) | undefined;

  public constructor(drawSize: number, cropSize: number, size: number, editing?: MaskEditing) {
    super({ clipArea: Shape.rect(0, 0, drawSize, drawSize), pickable: editing ? null : false });
    this.drawSize = drawSize;
    this.binTransform = spectrumTransform(drawSize, cropSize);
    this.shade = new MaskShade(drawSize, cropSize, size);
    this.outline = new Path(null, {
      stroke: Colors.maskOutlineColorProperty,
      lineWidth: L.plotStroke,
      pickable: false,
    });
    this.children = [this.shade, this.outline];
    this.updateHandles = editing ? this.createTools(editing, drawSize) : undefined;
  }

  public update(spec: MaskSpec, transmission: Float32Array, crop = this.shade.cropSize, size = this.shade.size): void {
    if (crop !== this.shade.cropSize || size !== this.shade.size) {
      this.binTransform = spectrumTransform(this.drawSize, crop);
      this.shade.setGrid(crop, size);
      this.refreshBrush?.();
    }
    this.shade.update(transmission);
    this.updateHandles?.(spec);
    const centre = this.binTransform.modelToViewPosition(Vector2.ZERO);
    const circle = (radius: number) =>
      Shape.circle(centre.x, centre.y, Math.max(L.plotStroke, this.binTransform.modelToViewDeltaX(radius)));
    this.outline.shape = null;
    switch (spec.kind) {
      case "open":
      case "painted":
        break;
      case "lowPass":
      case "highPass":
      case "phaseDot":
      case "dcBlock":
        this.outline.shape = circle(spec.radius);
        break;
      case "bandPass":
        this.outline.shape =
          spec.inner > 0
            ? circle(spec.outer).circle(centre, this.binTransform.modelToViewDeltaX(spec.inner))
            : circle(spec.outer);
        break;
      case "slit": {
        const far = this.shade.cropSize;
        const shape = new Shape();
        for (const side of [-1, 1]) {
          const edge = Vector2.createPolar((side * spec.width) / 2, spec.angle);
          const along = Vector2.createPolar(far, spec.angle + Math.PI / 2);
          const a = this.binTransform.modelToViewPosition(edge.minus(along));
          const b = this.binTransform.modelToViewPosition(edge.plus(along));
          shape.moveTo(a.x, a.y).lineTo(b.x, b.y);
        }
        this.outline.shape = shape;
        break;
      }
    }
  }

  public reset(): void {
    this.resetCursor?.();
  }

  private createTools(edit: MaskEditing, drawSize: number): (spec: MaskSpec) => void {
    const set = (property: NumberProperty, value: number) => {
      property.value = clamp(value, property.range.min, property.range.max);
    };
    const frame = new Bounds2(0, 0, drawSize, drawSize);
    const place = (node: OpticsDragHandle, position: Vector2) => {
      node.translation = this.binTransform.modelToViewPosition(position);
      node.pdomVisible = frame.containsPoint(node.translation);
    };
    const handle = (name: typeof a11y.radiusStringProperty, move: (point: Vector2) => void) => {
      const node = new OpticsDragHandle(
        name,
        a11y.dragHelpStringProperty,
        () => this.binTransform,
        move,
        () => describeMask(edit.getMask()),
      );
      this.addChild(node);
      return node;
    };
    const outer = handle(a11y.radiusStringProperty, (point) => set(edit.radiusProperty, point.x));
    const inner = handle(a11y.innerRadiusStringProperty, (point) => {
      set(edit.innerRadiusProperty, Math.min(edit.radiusProperty.value - 1, -point.x));
    });
    const width = handle(a11y.slitWidthStringProperty, (point) => {
      const spec = edit.getMask();
      if (spec.kind === "slit") {
        set(edit.slitWidthProperty, 2 * point.dot(Vector2.createPolar(1, spec.angle)));
      }
    });
    const angle = handle(a11y.slitAngleStringProperty, (point) => {
      const spec = edit.getMask();
      if (spec.kind === "slit" && point.magnitude > 0) {
        const base = spec.angle - (edit.slitAngleProperty.value * Math.PI) / 180;
        const degrees = ((point.angle - Math.PI / 2 - base) * 180) / Math.PI;
        set(edit.slitAngleProperty, ((degrees + 540) % 360) - 180);
      }
    });
    const brush = this.createBrush(edit, drawSize);

    return (spec) => {
      outer.visible = spec.kind === "lowPass" || spec.kind === "highPass" || spec.kind === "bandPass";
      inner.visible = spec.kind === "bandPass";
      width.visible = spec.kind === "slit";
      angle.visible = spec.kind === "slit";
      brush.visible = spec.kind === "painted";
      if (spec.kind === "lowPass" || spec.kind === "highPass" || spec.kind === "bandPass") {
        place(outer, new Vector2(spec.kind === "bandPass" ? spec.outer : spec.radius, 0));
        if (spec.kind === "bandPass") {
          place(inner, new Vector2(-spec.inner, 0));
        }
      } else if (spec.kind === "slit") {
        place(width, Vector2.createPolar(spec.width / 2, spec.angle));
        place(
          angle,
          Vector2.createPolar(this.binTransform.viewToModelDeltaX(I.angleHandleRadius), spec.angle + Math.PI / 2),
        );
      }
    };
  }

  private createBrush(edit: MaskEditing, drawSize: number): Node {
    const target = new (InteractiveHighlighting(Rectangle))(0, 0, drawSize, drawSize, {
      ...DRAGGABLE_OPTIONS,
      accessibleName: a11y.brushStringProperty,
      accessibleHelpText: a11y.brushHelpStringProperty,
      cursor: "crosshair",
    });
    const ring = new Circle(L.handleRadius, {
      stroke: Colors.secondGratingColorProperty,
      lineWidth: L.plotStroke,
      pickable: false,
    });
    target.mouseArea = target.touchArea = Shape.rect(0, 0, drawSize, drawSize);
    target.addChild(ring);
    this.addChild(target);
    let point = Vector2.ZERO;
    const move = (next: Vector2) => {
      const low = this.binTransform.viewToModelPosition(Vector2.ZERO).plusXY(0.5, 0.5);
      const high = this.binTransform.viewToModelPosition(new Vector2(drawSize, drawSize)).minusXY(0.5, 0.5);
      point = new Vector2(clamp(next.x, low.x, high.x), clamp(next.y, low.y, high.y));
      ring.translation = this.binTransform.modelToViewPosition(point);
    };
    const paint = (next: Vector2, connect: boolean) => {
      const previous = point;
      move(next);
      edit.paint(point, connect ? previous : point);
    };
    const announce = (pattern: typeof a11y.brushMovedStringProperty) =>
      target.addAccessibleResponse(
        StringUtils.fillIn(pattern.value, { x: toFixed(point.x, 0), y: toFixed(point.y, 0) }),
      );
    const announceStamp = () =>
      announce(edit.eraseProperty.value ? a11y.brushErasedStringProperty : a11y.brushPaintedStringProperty);
    const pointer = new DragListener({
      applyOffset: false,
      start: (_event, drag) => paint(this.binTransform.viewToModelPosition(drag.parentPoint), false),
      drag: (_event, drag) => paint(this.binTransform.viewToModelPosition(drag.parentPoint), true),
      end: (event) => {
        if (event) {
          announceStamp();
        }
      },
    });
    const keyboard = new KeyboardDragListener({
      dragDelta: L.handleStep,
      shiftDragDelta: L.fineHandleStep,
      drag: (_event, drag) => move(point.plus(this.binTransform.viewToModelDelta(drag.modelDelta))),
      end: (event) => {
        if (event) {
          announce(a11y.brushMovedStringProperty);
        }
      },
    });
    const stamp = new KeyboardListener({
      keyStringProperties: BRUSH_STAMP_HOTKEY.keyStringProperties,
      fire: (event) => {
        event?.preventDefault();
        edit.paint(point, point);
        announceStamp();
      },
    });
    target.addInputListener(pointer);
    target.addInputListener(keyboard);
    target.addInputListener(stamp);
    const resize = (radius: number) => {
      ring.radius = this.binTransform.modelToViewDeltaX(radius);
    };
    edit.brushRadiusProperty.link(resize);
    this.refreshBrush = () => {
      move(point);
      resize(edit.brushRadiusProperty.value);
    };
    this.resetCursor = () => move(Vector2.ZERO);
    this.resetCursor();
    target.disposeEmitter.addListener(() => {
      edit.brushRadiusProperty.unlink(resize);
      for (const listener of [pointer, keyboard, stamp]) {
        target.removeInputListener(listener);
        listener.dispose();
      }
    });
    return target;
  }
}

class MaskShade extends CanvasNode {
  private transmission: Float32Array | undefined;
  private readonly samples = new SampleCanvas("peak");
  private imageData: ImageData | undefined;
  private readonly repaint = () => this.refreshPixels();

  private readonly drawSize: number;
  public cropSize: number;
  public size: number;

  public constructor(drawSize: number, cropSize: number, size: number) {
    super({ canvasBounds: new Bounds2(0, 0, drawSize, drawSize), pickable: false });
    this.drawSize = drawSize;
    this.cropSize = cropSize;
    this.size = size;
    this.imageData = this.samples.createImage(cropSize);
    Colors.maskShadeColorProperty.lazyLink(this.repaint);
    Colors.thirdGratingColorProperty.lazyLink(this.repaint);
  }

  public setGrid(crop: number, size: number): void {
    this.cropSize = crop;
    this.size = size;
    this.imageData = this.samples.createImage(crop);
  }

  public update(transmission: Float32Array): void {
    this.transmission = transmission;
    this.refreshPixels();
  }

  private refreshPixels(): void {
    const data = this.transmission;
    if (!(data && this.imageData)) {
      return;
    }
    const first = (this.size - this.cropSize) / 2;
    const blocked = Colors.maskShadeColorProperty.value;
    const shifted = Colors.thirdGratingColorProperty.value;
    const pixels = this.imageData.data;
    let pixel = 0;
    for (let y = first; y < first + this.cropSize; y++) {
      for (let x = first; x < first + this.cropSize; x++) {
        const i = 2 * (y * this.size + x);
        const phaseShifted = Boolean(data[i + 1]);
        const color = phaseShifted ? shifted : blocked;
        pixels[pixel] = color.red;
        pixels[pixel + 1] = color.green;
        pixels[pixel + 2] = color.blue;
        pixels[pixel + 3] = I.maskShadeAlpha * (phaseShifted ? 1 : 1 - (data[i] ?? 1));
        pixel += 4;
      }
    }
    this.samples.put(this.imageData, this.cropSize);
    this.invalidatePaint();
  }

  public override paintCanvas(context: CanvasRenderingContext2D): void {
    this.samples.draw(context, this.drawSize);
  }

  public override dispose(): void {
    Colors.maskShadeColorProperty.unlink(this.repaint);
    Colors.thirdGratingColorProperty.unlink(this.repaint);
    this.transmission = undefined;
    this.imageData = undefined;
    this.samples.dispose();
    super.dispose();
  }
}
