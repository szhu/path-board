import assert from "node:assert/strict";
import test from "node:test";
import { matchTrainRows } from "../src/ui/boards/train-rows.ts";

function row(seconds, target = "WTC", color = "red") {
  return { arrivesAt: seconds * 1000, color, target };
}

test("an exact prediction match is preferred over a nearby new row", () => {
  const previous = matchTrainRows([], [row(100)]);
  const incoming = matchTrainRows(previous, [row(110), row(100)]);
  assert.equal(incoming[1].rowKey, previous[0].rowKey);
  assert.notEqual(incoming[0].rowKey, previous[0].rowKey);
});

test("same-time trains on different routes are distinct", () => {
  const previous = matchTrainRows([], [row(100)]);
  const incoming = matchTrainRows(previous, [
    row(100, "HOB"),
    row(100, "WTC", "green"),
  ]);
  assert.ok(incoming.every((train) => train.rowKey !== previous[0].rowKey));
});

test("row allocation depends only on the previous rows and incoming data", () => {
  const previous = matchTrainRows([], [row(100)]);
  const incoming = [row(110), row(140, "HOB")];
  const first = matchTrainRows(previous, incoming);
  matchTrainRows([], [row(400), row(480), row(600)]);
  assert.deepEqual(matchTrainRows(previous, incoming), first);
});
