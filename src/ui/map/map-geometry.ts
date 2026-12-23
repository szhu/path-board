import { required } from "../../extends/typescript.ts";
import { lines, routeEdges } from "../../transit/stations.ts";

export type Point = [number, number];

export const columns = {
  coast: 48,
  east: 68,
  grove: 35,
  middle: 55,
  terminal: 57,
  west: 29,
};

// Exchange lies directly on the Grove–WTC diagonal.
const exchangeRow =
  6 + (columns.middle - columns.grove) / (columns.east - columns.grove);

// Keep stations in map-reading order for keyboard navigation.
export const layout: [string, number, keyof typeof columns][] = [
  ["NWK", 0, "west"],
  ["33S", 0, "east"],
  ["HAR", 1.25, "west"],
  ["23S", 1, "east"],
  ["14S", 2, "east"],
  ["HOB", 2.9, "terminal"],
  ["09S", 3, "east"],
  ["JSQ", 4, "west"],
  ["CHR", 4, "east"],
  ["NEW", 5, "coast"],
  ["GRV", 6, "grove"],
  ["EXP", exchangeRow, "middle"],
  ["WTC", 7, "east"],
];

// Lane order and map colors, independent of the departure board's line colors.

// Preserve: At Exchange Place, the red and green were crossing over
// unnecessarily. Swapping the order at WTC–Exchange keeps the green line on the
// inside during the turn northwards.
export const mapColors: [string, string][] = [
  ["GRE", "#4d8d27"],
  ["BLU", "#2c74b8"],
  ["YEL", "#d4860d"],
  ["RED", "#c44339"],
];

export const labelPlacement: Record<string, string> = {
  EXP: "below-left",
  HOB: "above",
  NEW: "below-right",
};

export const columnSides: Partial<Record<keyof typeof columns, string>> = {
  grove: "west",
  terminal: "coast",
};

// Preserve: Have curved turns instead of angles where possible. Make the curves
// as large as possible without messing up alignment of things that should be in
// a row.

// Draw the major route bends, not a separate decorative S-curve at every
// station.
function cubicPoints(start: Point, c: Point, d: Point, end: Point): Point[] {
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32,
      k = 1 - t;
    return ([0, 1] as const).map(
      (j) =>
        k * k * k * start[j] +
        3 * k * k * t * c[j] +
        3 * k * t * t * d[j] +
        t * t * t * end[j],
    ) as Point;
  });
}

function arcPoints(angle: number, point: (angle: number) => Point) {
  return Array.from({ length: 33 }, (_, i) => point((angle * i) / 32));
}

function joinPoints(...pieces: Point[][]) {
  const joined: Point[] = [];
  for (const piece of pieces)
    for (const point of piece) {
      const last = joined.at(-1);
      if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-7)
        joined.push(point);
    }
  return joined;
}

export function mapEdgePoints(
  key: string,
  points: Map<string, Point>,
): Point[] {
  const [a, b] = key.split("/");
  const start = required(points.get(required(a))),
    end = required(points.get(required(b)));
  const [ax, ay] = start,
    [bx, by] = end,
    dx = bx - ax,
    dy = by - ay;

  // Hoboken is a stub terminal: turn west, then green continues straight south
  // and blue doubles back into the uptown crossing.
  if (key === "HOB/NEW") {
    const r = Math.min(-dx, dy);
    const arc = arcPoints(Math.PI / 2, (t) => [
      ax - r * Math.sin(t),
      ay + r * (1 - Math.cos(t)),
    ]);
    return joinPoints(arc, [end]);
  }

  // Blue and orange use the same eastward corridor and Manhattan turn. Their
  // lanes are separated by the normal offsets below.
  if (key === "HOB/CHR" || key === "NEW/CHR") {
    const [hx, hy] = required(points.get("HOB")),
      [nx, ny] = required(points.get("NEW"));
    const r = Math.min((bx - hx) * 0.32, (ny - by) * 0.25);
    const crossY = by + r;
    const last = arcPoints(Math.PI / 2, (t) => [
      bx - r + r * Math.sin(t),
      by + r * Math.cos(t),
    ]);
    if (key === "HOB/CHR") {
      const rx = Math.max(3, hx - nx - 8),
        ry = (crossY - hy) / 2;
      const u = arcPoints(Math.PI, (t) => [
        hx - rx * Math.sin(t),
        hy + ry * (1 - Math.cos(t)),
      ]);
      return joinPoints(u, last);
    }
    const nr = Math.min((ay - crossY) * 0.75, (hx - ax) * 0.9);
    const corner = arcPoints(Math.PI / 2, (t) => [
      ax + nr * (1 - Math.cos(t)),
      crossY + nr * (1 - Math.sin(t)),
    ]);
    return joinPoints([start], corner, last);
  }

  if (key === "JSQ/GRV")
    return cubicPoints(
      start,
      [ax, ay + dy * 0.68],
      [ax + dx * 0.28, by - dy * 0.04],
      end,
    );
  if (key === "GRV/NEW")
    return cubicPoints(start, [ax + dx * 0.8, ay], [bx, ay + dy * 0.45], end);

  if (key === "NEW/EXP") {
    const [wx, wy] = required(points.get("WTC"));
    // Meet the straight red/green WTC approach tangentially.
    const run = dx * 0.65;
    return cubicPoints(
      start,
      [ax, ay + dy * 0.62],
      [bx - run, by - (run * (wy - by)) / (wx - bx)],
      end,
    );
  }
  return [start, end];
}

// Around the river crossings, neighboring routes retain distinct, parallel
// lanes even where their station-to-station edges differ.
export const edgeLaneEnds: Record<string, Point> = {
  "GRV/NEW": [-2.5, -2.5],
  "HOB/CHR": [-2.5, -2.5],
  "HOB/NEW": [2.5, 2.5],
  "NEW/CHR": [2.5, 2.5],
  "NEW/EXP": [-2.5, -2.5],
};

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

// Divide each row at the midpoints between dots so adjoining targets never
// overlap.
export const mapTargets = layout.map(([code, row, side]) => {
  const x = columns[side];
  const rowColumns = layout
    .filter(([, r]) => Math.abs(r - row) < 1)
    .map(([, , col]) => columns[col]);
  const leftLimit = side === "east" ? x - 12 : 0;
  const rightLimit = side === "east" || side === "middle" ? 100 : x + 12;
  const left = Math.max(
    leftLimit,
    ...rowColumns.filter((v) => v < x).map((v) => (v + x) / 2),
  );
  const right = Math.min(
    rightLimit,
    ...rowColumns.filter((v) => v > x).map((v) => (v + x) / 2),
  );
  return {
    code,
    side: columnSides[side] ?? side,
    style: {
      "--dot-x": ((x - left) / (right - left)) * 100 + "%",
      "--row": row,
      "left": left + "%",
      "width": right - left + "%",
    },
  };
});
