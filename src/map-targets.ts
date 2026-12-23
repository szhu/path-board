import { columnSides, columns, layout } from "./data/map.ts";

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
