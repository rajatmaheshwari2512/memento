import { clamp } from 'lodash-es';

export type Point = [number, number];

export function pointOn(element: Element, event: PointerEvent): Point {
  const box = element.getBoundingClientRect();
  return [clamp((event.clientX - box.left) / box.width, 0, 1), clamp((event.clientY - box.top) / box.height, 0, 1)];
}

// Whether a press draws (a finger, a pen, or the mouse's main button); if so, `element` captures
// it.
export function captureDrawingPress(element: Element, event: PointerEvent) {
  if (event.button > 0) {
    return false;
  }
  element.setPointerCapture(event.pointerId);
  return true;
}

export const movedPast = (from: Point, to: Point, step: number) => Math.hypot(to[0] - from[0], to[1] - from[1]) > step;
