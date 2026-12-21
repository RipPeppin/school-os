import type { PointerEvent } from "react";

export type TouchStart = { x: number; y: number; id: number };

/** Return inline direction so a gesture mirrors with the interface. Ignore scrolling and
 * multi-touch. Native pinch zoom and vertical scrolling still get the browser's pointercancel. */
export function swipe(start: TouchStart | null, end: PointerEvent<HTMLElement>) {
  if (!start || end.pointerId !== start.id || end.pointerType !== "touch" || !end.isPrimary)
    return 0;
  const dx = end.clientX - start.x;
  if (Math.abs(dx) < 64 || Math.abs(dx) < 2 * Math.abs(end.clientY - start.y)) return 0;
  return Math.sign(dx) * (end.currentTarget.matches(":dir(rtl)") ? -1 : 1);
}
