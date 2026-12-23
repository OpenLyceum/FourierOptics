import { DerivedProperty, Multilink, PatternStringProperty } from "scenerystack/axon";
import { StringUtils } from "scenerystack/phetcommon";
import { HBox, Node, PDOMUtils, type Text } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import { RectangularPushButton } from "scenerystack/sun";
import Colors from "../../FourierOpticsColors.js";
import { OPTICS_LAYOUT as L } from "../../FourierOpticsConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import { FLAT_PANEL_PUSH_BUTTON_OPTIONS } from "../FourierOpticsButtonOptions.js";
import { FourierOpticsPanel } from "../FourierOpticsPanel.js";
import type { FourierEngineInfo } from "../fourier/createFourierEngine.js";
import type { FourierScreenModel } from "../fourier/FourierScreenModel.js";
import { label } from "./controls.js";

function backendName(value: FourierEngineInfo, gpu: string, cpu: string, fallback: string): string {
  return value.backend === "webgpu" ? gpu : value.degraded ? fallback : cpu;
}

export function backendDescription(model: FourierScreenModel) {
  const strings = StringManager.getInstance().getPreferences();
  return new DerivedProperty(
    [
      model.engineInfoProperty,
      strings.gpuStringProperty,
      strings.cpuStringProperty,
      strings.fallbackStringProperty,
      strings.badgeA11yStringProperty,
    ],
    (value, gpu, cpu, fallback, pattern) =>
      StringUtils.fillIn(pattern, { backend: backendName(value, gpu, cpu, fallback), size: value.size }),
  );
}

export type BackendStatus = { node: Node; badge: Text; notice: Node | undefined };

/** The backend badge and the dismissible fallback notice, positioned by layoutScreen(). */
export function backendStatus(model: FourierScreenModel): BackendStatus {
  const strings = StringManager.getInstance().getPreferences();
  const info = model.engineInfoProperty;
  const backendProperty = new DerivedProperty(
    [info, strings.gpuStringProperty, strings.cpuStringProperty, strings.fallbackStringProperty],
    backendName,
  );
  const sizeProperty = new DerivedProperty([info], (value) => value.size);
  const badgeText = new PatternStringProperty(strings.badgeStringProperty, {
    backend: backendProperty,
    size: sizeProperty,
  });
  const badge = label(badgeText, { font: new PhetFont(L.smallFontSize) });
  let notice: Node | undefined;
  const dismissed = model.preferences?.noticeDismissedProperty;
  if (dismissed) {
    const reasonProperty = new DerivedProperty(
      [info, strings.unavailableStringProperty, strings.tooSlowStringProperty],
      (value, unavailable, tooSlow) => (value.gpuTooSlow ? tooSlow : unavailable),
    );
    const dismissButton = new RectangularPushButton({
      ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
      accessibleName: strings.dismissStringProperty,
      accessibleHelpText: strings.dismissHelpStringProperty,
      content: label(strings.dismissStringProperty, { fill: Colors.controlSurfaceTextColorProperty }),
      listener: () => {
        // Hiding the focused button would drop keyboard focus, so pass it to the next control.
        if (dismissButton.focused) {
          PDOMUtils.getNextFocusable().focus();
        }
        dismissed.value = true;
      },
    });
    const note = new FourierOpticsPanel(
      new HBox({
        spacing: L.smallGap,
        children: [
          label(reasonProperty, {
            tagName: "p",
            innerContent: reasonProperty,
            font: new PhetFont(L.smallFontSize),
          }),
          dismissButton,
        ],
      }),
    );
    const visibility = Multilink.multilink([info, dismissed], (value, hidden) => {
      note.visible = value.degraded && !hidden;
    });
    note.disposeEmitter.addListener(() => {
      visibility.dispose();
      reasonProperty.dispose();
    });
    notice = note;
  }
  badge.disposeEmitter.addListener(() => {
    badgeText.dispose();
    sizeProperty.dispose();
    backendProperty.dispose();
  });
  return { node: new Node({ children: notice ? [notice, badge] : [badge] }), badge, notice };
}
