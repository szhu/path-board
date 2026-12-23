import assert from "node:assert/strict";
import test from "node:test";
import { routeEdges, routes } from "../src/transit/stations.ts";
import { columns, layout, mapEdgePoints } from "../src/ui/map/map-geometry.ts";
import { stationHitAt } from "../src/ui/map/map-gesture.ts";

function locations(width, height) {
  return new Map(
    layout.map(([code, row, side]) => [
      code,
      [(columns[side] * width) / 100, row * height],
    ]),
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

function box(left, top, right, bottom) {
  return { bottom, left, right, top };
}

test("station hit testing accepts either visible box, with a 30px maximum distance", () => {
  const markup = new Map([
    ["A", [box(0, 0, 10, 10), box(20, 0, 50, 10)]],
    ["B", [box(150, 0, 160, 10)]],
  ]);
  assert.equal(stationHitAt(5, 5, markup), "A");
  assert.equal(stationHitAt(35, 5, markup), "A");
  assert.equal(stationHitAt(15, 5, markup), "A"); // Both boxes belong to the same station.
  assert.equal(stationHitAt(80, 5, markup), "A");
  assert.equal(stationHitAt(81, 5, markup), undefined);
  assert.equal(stationHitAt(80, 11, markup), undefined); // Euclidean distance exceeds 30.
});

test("a nearby station must be more than twice as close as the runner-up", () => {
  const markup = new Map([
    ["A", [box(0, 0, 10, 10)]],
    ["B", [box(40, 0, 50, 10)]],
  ]);
  assert.equal(stationHitAt(19, 5, markup), "A");
  assert.equal(stationHitAt(20, 5, markup), undefined); // Exactly 2:1.
  assert.equal(stationHitAt(25, 5, markup), undefined);
  assert.equal(stationHitAt(31, 5, markup), "B");
  assert.equal(stationHitAt(40, 5, markup), "B");
});

test("overlapping direct hits are ambiguous and the gap between dot and label is not a box", () => {
  const markup = new Map([
    ["A", [box(0, 0, 10, 10), box(80, 0, 90, 10)]],
    ["B", [box(35, 0, 45, 10)]],
  ]);
  assert.equal(stationHitAt(40, 5, markup), "B");
  markup.set("B", [box(5, 0, 15, 10)]);
  assert.equal(stationHitAt(7, 5, markup), undefined);
});
