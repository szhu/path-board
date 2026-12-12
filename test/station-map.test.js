import assert from "node:assert/strict";
import test from "node:test";
import { mapEdgePoints } from "../src/station-map.js";
import { routeEdges, routes } from "../src/stations.js";

function locations(width, height) {
  return new Map(
    Object.entries({
      "09S": [68, 3],
      "14S": [68, 2],
      "23S": [68, 1],
      "33S": [68, 0],
      "CHR": [68, 4],
      "EXP": [55, 6 + 20 / 33],
      "GRV": [35, 6],
      "HAR": [29, 1.25],
      "HOB": [57, 2.9],
      "JSQ": [29, 4],
      "NEW": [48, 5],
      "NWK": [29, 0],
      "WTC": [68, 7],
    }).map(([k, [x, y]]) => [k, [(x * width) / 100, y * height]]),
  );
}

test("drawn routes preserve station endpoints at narrow and wide sizes", () => {
  for (const width of [288, 358, 466])
    for (const height of [34, 56]) {
      const points = locations(width, height);
      for (const route of routes)
        for (const [a, b] of routeEdges(route)) {
          const edge = mapEdgePoints(a + "/" + b, points);
          assert(
            Math.hypot(...edge[0].map((v, i) => v - points.get(a)[i])) < 1e-6,
          );
          assert(
            Math.hypot(...edge.at(-1).map((v, i) => v - points.get(b)[i])) <
              1e-6,
          );
          assert(edge.every((point) => point.every(Number.isFinite)));
        }
      assert.deepEqual(mapEdgePoints("GRV/EXP", points), [
        points.get("GRV"),
        points.get("EXP"),
      ]);
      assert.deepEqual(mapEdgePoints("EXP/WTC", points), [
        points.get("EXP"),
        points.get("WTC"),
      ]);
    }
});

// Preserve: Keep the turns as reminiscent of how they are on the real PATH map.
// In particular, have the Hoboken U-turn.
test("green continues straight south after leaving Hoboken; orange continues north through Newport", () => {
  const points = locations(288, 56);
  const green = mapEdgePoints("HOB/NEW", points);
  const blue = mapEdgePoints("HOB/CHR", points);
  assert(green.every(([x]) => x >= points.get("NEW")[0] - 1e-6));
  assert(blue.some(([x]) => x < points.get("HOB")[0]));
  const orange = mapEdgePoints("NEW/CHR", points);
  assert(orange[1][1] < orange[0][1]);
  assert(
    orange.every(
      ([x, y], i) =>
        i === 0 ||
        (x >= orange[i - 1][0] - 1e-6 && y <= orange[i - 1][1] + 1e-6),
    ),
  );
});
