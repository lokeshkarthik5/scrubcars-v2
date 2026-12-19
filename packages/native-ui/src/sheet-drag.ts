/**
 * When a sheet's panel may take a drag from its list (Android), and how far it has moved.
 * Pure, so it can be tested without React Native.
 *
 * B3: the panel used to capture as soon as the list read 0 and the finger had moved 8 px
 * down in total. Scrolling the list back up to its top in one drag passed both tests at
 * once, so the sheet grabbed mid-scroll and jumped by the whole drag, or closed. Now the
 * list must already sit at its top when the finger goes down, and the sheet moves only by
 * what the finger travels after it takes over.
 */

/** Down this far (px) before the panel takes the drag from its list. */
export const PANEL_SLOP = 8;
/** Dragged this far (px) past where it was taken, letting go closes the sheet. */
export const CLOSE_DISTANCE = 80;
/** Or flicked down this fast (px/ms). */
export const CLOSE_VELOCITY = 0.8;

export function panelMayCapture({
  canDrag,
  atTopOnDown,
  scrollTop,
  dy,
  dx,
}: {
  /** The sheet can be dismissed. */
  canDrag: boolean;
  /** The list sat at its top when this finger went down. */
  atTopOnDown: boolean;
  /** The list's scroll offset now. */
  scrollTop: number;
  /** The finger's travel since it went down. */
  dy: number;
  dx: number;
}): boolean {
  return canDrag && atTopOnDown && scrollTop <= 0 && dy > PANEL_SLOP && dy > Math.abs(dx) * 1.5;
}

/** How far the sheet sits below its rest: the travel since `origin`, the finger's dy when the drag was taken. */
export function sheetOffset(dy: number, origin: number): number {
  return Math.max(0, dy - origin);
}

export function closesOnRelease(dy: number, origin: number, vy: number): boolean {
  return dy - origin > CLOSE_DISTANCE || vy > CLOSE_VELOCITY;
}
