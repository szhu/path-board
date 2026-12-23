import {
  columns,
  edgeLaneEnds,
  layout,
  mapColors,
  mapEdgePoints,
} from "./data/map.js";
import { lines, routeEdges } from "./stations.js";

function routeSegments() {
  const segments = new Map();
  for (const [id, color] of mapColors) {
    const route = lines.find((line) => line.scheduleId === id).stops;
    for (const edge of routeEdges(route)) {
      const key = edge.join("/");
      if (!segments.has(key)) segments.set(key, []);
      segments.get(key).push(color);
    }
  }
  return segments;
}

const segments = routeSegments();

function lanePoints(points, startOffset, endOffset) {
  return points.map(([x, y], i) => {
    const [ax, ay] = points[Math.max(i - 1, 0)],
      [bx, by] = points[Math.min(i + 1, points.length - 1)];
    const length = Math.hypot(bx - ax, by - ay);
    const offset =
      startOffset + ((endOffset - startOffset) * i) / (points.length - 1);
    return [
      x + ((ay - by) * offset) / length,
      y + ((bx - ax) * offset) / length,
    ];
  });
}

export function mapTracks(width, height) {
  const points = new Map(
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
