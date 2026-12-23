import type { Bounds2 } from "scenerystack/dot";
import type { Node } from "scenerystack/scenery";
import { OPTICS_LAYOUT as L, SCREEN_VIEW_MARGIN } from "../../FourierOpticsConstants.js";
import type { BackendStatus } from "./backendStatus.js";

/**
 * Keeps the screen content centered between the fallback notice and the backend badge, and
 * shrinks it when it does not fit. Runs again whenever the content or the notice changes size,
 * so controls that appear or disappear cannot leave the content off-center.
 */
export function layoutScreen(body: Node, status: BackendStatus, bounds: Bounds2, margin = SCREEN_VIEW_MARGIN): void {
  const update = () => {
    const { notice, badge } = status;
    if (notice) {
      notice.centerX = bounds.centerX;
      notice.top = bounds.minY + L.smallGap;
    }
    badge.left = bounds.minX + SCREEN_VIEW_MARGIN;
    badge.bottom = bounds.maxY - SCREEN_VIEW_MARGIN;
    const top = notice?.visible ? notice.bottom + L.smallGap : bounds.minY + margin;
    const { width, height } = body.localBounds;
    const scale = Math.min(
      1,
      (bounds.width - 2 * SCREEN_VIEW_MARGIN) / width,
      (badge.top - L.smallGap / 2 - top) / height,
    );
    body.setScaleMagnitude(scale);
    body.centerX = bounds.centerX;
    body.top = top;
  };
  const sources = [body, status.badge, ...(status.notice ? [status.notice] : [])];
  for (const node of sources) {
    node.localBoundsProperty.lazyLink(update);
    node.disposeEmitter.addListener(() => node.localBoundsProperty.unlink(update));
  }
  const { notice } = status;
  if (notice) {
    notice.visibleProperty.lazyLink(update);
    notice.disposeEmitter.addListener(() => notice.visibleProperty.unlink(update));
  }
  update();
}
