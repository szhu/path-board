import type { Point } from "./data/map.ts";
import {
  columns,
  edgeLaneEnds,
  layout,
  mapColors,
  mapEdgePoints,
} from "./data/map.ts";
import { required } from "./invariants.ts";
import { lines, routeEdges } from "./stations.ts";

function routeSegments() {
  const segments = new Map<string, string[]>();
  for (const [id, color] of mapColors) {
    const route = required(lines.find((line) => line.scheduleId === id)).stops;
    for (const edge of routeEdges(route)) {
      const key = edge.join("/");
      if (!segments.has(key)) segments.set(key, []);
      required(segments.get(key)).push(color);
    }
  }
  return segments;
}

const segments = routeSegments();

function lanePoints(
  points: Point[],
  startOffset: number,
  endOffset: number,
): Point[] {
  return points.map(([x, y], i) => {
    const [ax, ay] = required(points[Math.max(i - 1, 0)]),
      [bx, by] = required(points[Math.min(i + 1, points.length - 1)]);
    const length = Math.hypot(bx - ax, by - ay);
    const offset =
      startOffset + ((endOffset - startOffset) * i) / (points.length - 1);
    return [
      x + ((ay - by) * offset) / length,
      y + ((bx - ax) * offset) / length,
    ];
  });
}

export function mapTracks(width: number, height: number) {
  const points = new Map<string, Point>(
    layout.map(([code, row, side]) => [
      code,
      [(width * columns[side]) / 100, (height * (row + 0.5)) / 8],
    ]),
  );
  return [...segments].flatMap(([key, colors]) => {
    const edge = mapEdgePoints(key, points);
    return colors.map((color, index) => {
      const offset = (index - (colors.length - 1) / 2) * 5;
      const [from, to] = edgeLaneEnds[key] ?? [offset, offset];
      return {
        color,
        key: key + ":" + index,
        points: lanePoints(edge, from, to),
      };
    });
  });
}
