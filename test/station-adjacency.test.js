import assert from "node:assert/strict";
import test from "node:test";
import { adjacentStations } from "../src/transit/stations.ts";

test("a station at a branch offers neighbors on every route without duplicates", () => {
  assert.deepEqual(
    new Set(adjacentStations("NEW")),
    new Set(["HOB", "EXP", "GRV", "CHR"]),
  );
  assert.equal(adjacentStations("NEW").length, 4);
});

test("unknown stations have no adjacent stations", () => {
  assert.deepEqual(adjacentStations("unknown"), []);
});
