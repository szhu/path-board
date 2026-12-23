import { constants } from "./constants.js";
import { extendStationRange } from "./stations.js";

function distanceToBox(x, y, { left, right, top, bottom }) {
  return Math.hypot(
    Math.max(left - x, 0, x - right),
    Math.max(top - y, 0, y - bottom),
  );
}

// Preserve: Directly inside the bounding box of the visible markup counts. If
// within 30px, is it more than twice as close to the closest bounding box of
// the selected one versus the second closest one?
export function stationHitAt(x, y, markup) {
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

export function bindStationGesture(diagram, onGesture) {
  let pointerId;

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
  function finish(event) {
    if (pointerId !== event.pointerId) return;
    pointerId = undefined;
    onGesture(event, event.type === "pointerup" ? "drop" : "end");
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    diagram.addEventListener(type, finish);
  }
  diagram.addEventListener("contextmenu", (event) => event.preventDefault());
}

export function updateStationPreview(preview, target) {
  if (target.code) {
    const next = extendStationRange(preview.range, target.code);
    return next
      ? { cancel: false, contact: target.code, range: next }
      : { ...preview, cancel: true };
  }
  return { ...preview, cancel: Boolean(target.outside) };
}
