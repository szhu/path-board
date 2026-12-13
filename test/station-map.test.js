import assert from "node:assert/strict";
import test from "node:test";
import {
  bindStationGesture,
  mapEdgePoints,
  stationHitAt,
} from "../src/station-map.js";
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

test("station presses share the same selection flow regardless of duration or distance", () => {
  for (const [duration, distance, release, expected] of [
    [100, 0, "pointerup", ["start", "drop"]],
    [1000, 0, "pointerup", ["start", "drop"]],
    [1000, 1, "pointerup", ["start", "move", "drop"]],
    [1000, 30, "pointerup", ["start", "move", "drop"]],
    [1000, 0, "pointercancel", ["start", "end"]],
  ]) {
    const button = new EventTarget();
    button.setPointerCapture = () => {};
    const actions = [];
    bindStationGesture(button, (_event, phase) => {
      actions.push(phase);
      return true;
    });
    function send(type, timeStamp, clientX, detail = 1) {
      const event = new Event(type);
      for (const [name, value] of Object.entries({
        button: 0,
        clientX,
        clientY: 0,
        detail,
        isPrimary: true,
        pointerId: 1,
        pointerType: detail ? "touch" : "",
        timeStamp,
      }))
        Object.defineProperty(event, name, { value });
      button.dispatchEvent(event);
    }
    send("pointerdown", 0, 0);
    if (distance) send("pointermove", duration / 2, distance);
    send(release, duration, distance);
    send("click", duration, distance);
    assert.deepEqual(actions, expected);
  }
});

test("gestures begun outside any station target do not capture or commit", () => {
  const diagram = new EventTarget();
  diagram.setPointerCapture = () => assert.fail("no station was hit");
  const actions = [];
  bindStationGesture(diagram, (_event, phase) => {
    actions.push(phase);
    return false;
  });
  for (const type of ["pointerdown", "pointermove", "pointerup"]) {
    const event = new Event(type);
    for (const [key, value] of Object.entries({
      button: 0,
      isPrimary: true,
      pointerId: 1,
    }))
      Object.defineProperty(event, key, { value });
    diagram.dispatchEvent(event);
  }
  assert.deepEqual(actions, ["start"]);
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
