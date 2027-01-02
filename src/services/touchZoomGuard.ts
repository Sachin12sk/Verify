/**
 * Global touch and gesture guard to prevent accidental pinch-to-zoom and
 * double-tap enlargement on mobile browsers and Capacitor Android WebViews.
 *
 * Design principles:
 * - Never blocks single-finger scrolling, swiping, or rapid taps on buttons/steppers.
 * - Never disables text selection or Android system font scaling.
 * - Explicitly exempts elements inside `[data-allow-pinch-zoom="true"]` (e.g. live maps).
 */

export const ZOOM_EXEMPT_ATTR = 'data-allow-pinch-zoom';

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'LABEL', 'SUMMARY', 'OPTION']);

export const DOUBLE_TAP_MAX_DELAY_MS = 320;
export const DOUBLE_TAP_MAX_DISTANCE_PX = 32;

export function isZoomExemptTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') {
    return false;
  }
  return Boolean((target as Element).closest(`[${ZOOM_EXEMPT_ATTR}="true"]`));
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target) return false;
  const el = target as HTMLElement;
  if (typeof el.tagName === 'string' && EDITABLE_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  if (el.isContentEditable) return true;
  if (typeof el.closest === 'function') {
    if (el.closest('input, textarea, select, [contenteditable="true"]')) {
      return true;
    }
  }
  return false;
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!target) return false;
  const el = target as HTMLElement;
  if (typeof el.tagName === 'string' && INTERACTIVE_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  if (typeof el.closest === 'function') {
    if (
      el.closest(
        'button, a, label, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"]'
      )
    ) {
      return true;
    }
  }
  return false;
}

export function shouldBlockMultiTouch(
  touchCount: number,
  target: EventTarget | null
): boolean {
  if (touchCount <= 1) return false;
  return !isZoomExemptTarget(target);
}

export function shouldBlockDoubleTapZoom(params: {
  elapsedMs: number;
  distancePx: number;
  target: EventTarget | null;
  maxDelayMs?: number;
  maxDistancePx?: number;
}): boolean {
  const maxDelay = params.maxDelayMs ?? DOUBLE_TAP_MAX_DELAY_MS;
  const maxDistance = params.maxDistancePx ?? DOUBLE_TAP_MAX_DISTANCE_PX;
  if (params.elapsedMs <= 0 || params.elapsedMs >= maxDelay) return false;
  if (params.distancePx > maxDistance) return false;
  if (isZoomExemptTarget(params.target)) return false;
  if (isEditableTarget(params.target)) return false;
  // Never suppress rapid clicks on buttons, links, tabs, or +/- quantity steppers
  if (isInteractiveTarget(params.target)) return false;
  return true;
}

export function installGlobalTouchZoomGuard(): () => void {
  if (typeof document === 'undefined') return () => {};

  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  const onTouchStart = (e: TouchEvent) => {
    if (shouldBlockMultiTouch(e.touches.length, e.target)) {
      if (e.cancelable) e.preventDefault();
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    if (shouldBlockMultiTouch(e.touches.length, e.target)) {
      if (e.cancelable) e.preventDefault();
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    // Only consider single-finger tap sequences
    if (e.touches.length > 0 || e.changedTouches.length !== 1) {
      lastTapTime = 0;
      return;
    }
    const touch = e.changedTouches[0];
    const now = Date.now();
    const dx = touch.clientX - lastTapX;
    const dy = touch.clientY - lastTapY;
    const distance = Math.hypot(dx, dy);
    const elapsed = now - lastTapTime;

    if (
      lastTapTime > 0 &&
      shouldBlockDoubleTapZoom({
        elapsedMs: elapsed,
        distancePx: distance,
        target: e.target,
      })
    ) {
      if (e.cancelable) e.preventDefault();
      lastTapTime = 0;
      return;
    }

    lastTapTime = now;
    lastTapX = touch.clientX;
    lastTapY = touch.clientY;
  };

  const onGestureEvent = (e: Event) => {
    if (!isZoomExemptTarget(e.target) && e.cancelable) {
      e.preventDefault();
    }
  };

  document.addEventListener('touchstart', onTouchStart, { passive: false });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onTouchEnd, { passive: false });
  document.addEventListener('gesturestart', onGestureEvent, { passive: false });
  document.addEventListener('gesturechange', onGestureEvent, { passive: false });

  return () => {
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchmove', onTouchMove);
    document.removeEventListener('touchend', onTouchEnd);
    document.removeEventListener('gesturestart', onGestureEvent);
    document.removeEventListener('gesturechange', onGestureEvent);
  };
}
