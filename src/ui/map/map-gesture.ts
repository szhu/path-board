import { constants } from "../../constants.ts";
import { required } from "../../extends/typescript.ts";
import { adjacentStations, stationNames } from "../../transit/stations.ts";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

export interface StationPreview {
  cancel: boolean;
  contact: string;
  range: string[];
}

export interface StationTarget {
  code?: string;
  outside?: boolean;
}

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

// When the pointer jumps over stops, fill only an unambiguous shortest path.
function shortestPath(
  from: string | undefined,
  to: string,
  excluded: string[] = [],
) {
  if (
    from === undefined ||
    !Object.hasOwn(stationNames, from) ||
    !Object.hasOwn(stationNames, to)
  )
    return null;
  const queue = [[from]],
    blocked = new Set(excluded);
  let best: string[] | undefined;
  for (let i = 0; i < queue.length; i++) {
    const path = required(queue[i]),
      last = path.at(-1);
    if (best && path.length > best.length) break;
    if (last === to) {
      if (best) return null;
      best = path;
    } else {
      for (const next of adjacentStations(last)) {
        if (!blocked.has(next) && !path.includes(next))
          queue.push([...path, next]);
      }
    }
  }
  return best ?? null;
}

export function extendStationRange(current: string[], target: string) {
  const index = current.indexOf(target);
  if (index >= 0) return current.slice(0, index + 1);
  const next = shortestPath(current.at(-1), target, current.slice(0, -1));
  return next ? [...current, ...next.slice(1)] : null;
}
