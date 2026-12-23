type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

export type GesturePhase = "start" | "move" | "end" | "drop";

export interface StationPreview {
  cancel: boolean;
  contact: string;
  range: string[];
}

export interface StationTarget {
  code?: string;
  outside?: boolean;
}

import { constants } from "./constants.ts";
import { extendStationRange } from "./stations.ts";

function distanceToBox(
  x: number,
  y: number,
  { left, right, top, bottom }: Box,
) {
  return Math.hypot(
    Math.max(left - x, 0, x - right),
    Math.max(top - y, 0, y - bottom),
  );
}

// Preserve: Directly inside the bounding box of the visible markup counts. If
// within 30px, is it more than twice as close to the closest bounding box of
// the selected one versus the second closest one?
export function stationHitAt(x: number, y: number, markup: Map<string, Box[]>) {
  const [closest, second] = [...markup]
    .map(([code, boxes]) => ({
      code,
      distance: Math.min(...boxes.map((box) => distanceToBox(x, y, box))),
    }))
    .sort((a, b) => a.distance - b.distance);
  if (
    closest &&
    closest.distance <= constants.mapHitRadiusPx &&
    closest.distance * constants.mapHitDistanceRatio <
      (second?.distance ?? Infinity)
  )
    return closest.code;
}

export function bindStationGesture(
  diagram: HTMLElement,
  onGesture: (event: PointerEvent, phase: GesturePhase) => boolean | void,
) {
  let pointerId: number | undefined;

  diagram.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || pointerId !== undefined)
      return;
    if (!onGesture(event, "start")) return;
    pointerId = event.pointerId;
    diagram.setPointerCapture(pointerId);
  });
  diagram.addEventListener("pointermove", (event) => {
    if (pointerId === event.pointerId) onGesture(event, "move");
  });

  function finish(event: PointerEvent) {
    if (pointerId !== event.pointerId) return;
    pointerId = undefined;
    onGesture(event, event.type === "pointerup" ? "drop" : "end");
  }
  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const) {
    diagram.addEventListener(type, finish);
  }
  diagram.addEventListener("contextmenu", (event) => event.preventDefault());
}

export function updateStationPreview(
  preview: StationPreview,
  target: StationTarget,
): StationPreview {
  if (target.code) {
    const next = extendStationRange(preview.range, target.code);
    return next
      ? { cancel: false, contact: target.code, range: next }
      : { ...preview, cancel: true };
  }
  return { ...preview, cancel: Boolean(target.outside) };
}
