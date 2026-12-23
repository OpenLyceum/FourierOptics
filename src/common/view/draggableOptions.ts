import { AccessibleDraggableOptions } from "scenerystack/scenery-phet";
import { StringManager } from "../../i18n/StringManager.js";

/**
 * Options for targets moved with the arrow keys. The application role makes screen readers
 * pass those keys through, which they commonly do not do for a button.
 */
export const DRAGGABLE_OPTIONS = {
  ...AccessibleDraggableOptions,
  accessibleRoleDescription: StringManager.getInstance().getCommonStrings().movableStringProperty,
};
