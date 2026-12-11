import assert from "node:assert/strict";
import test from "node:test";
import {
  adjacentStations,
  departureDirection,
  directionFilterName,
  extendStationRange,
  lines,
  stationNames,
  terminalsInDirection,
  validStationPath,
} from "../src/stations.js";

test("all physical edges are shared, undirected, including overnight service", () => {
  for (const line of lines) {
    assert(validStationPath(line.stops));
    assert(validStationPath([...line.stops].reverse()));
    for (const [i, code] of line.stops.entries()) {
      if (i) assert(adjacentStations(code).includes(line.stops[i - 1]));
    }
  }
  assert(!validStationPath(["NEW", "WTC"]));
  assert(!validStationPath(["NEW", "HOB", "NEW"]));
});
test("cross-line drags, reverse and backtracking", () => {
  assert.deepEqual(extendStationRange(["NEW", "HOB"], "CHR"), [
    "NEW",
    "HOB",
    "CHR",
  ]);
  assert.deepEqual(extendStationRange(["CHR", "HOB"], "NEW"), [
    "CHR",
    "HOB",
    "NEW",
  ]);
  assert.deepEqual(extendStationRange(["NEW", "HOB", "CHR"], "HOB"), [
    "NEW",
    "HOB",
  ]);
  assert.deepEqual(extendStationRange(["33S"], "CHR"), [
    "33S",
    "23S",
    "14S",
    "09S",
    "CHR",
  ]);
  assert.deepEqual(extendStationRange(["NEW", "EXP"], "GRV"), [
    "NEW",
    "EXP",
    "GRV",
  ]);
  assert.equal(extendStationRange(["HOB"], "GRV")?.at(-1), "GRV");
});
test("direction at tapped station defines the global terminal set", () => {
  assert.deepEqual([...terminalsInDirection("CHR", "left")].sort(), [
    "HOB",
    "JSQ",
  ]);
  assert.deepEqual([...terminalsInDirection("14S", "down")].sort(), [
    "HOB",
    "JSQ",
  ]);
  assert.equal(departureDirection("CHR", "JSQ"), "left");
  assert.equal(departureDirection("14S", "JSQ"), "down");
  assert.equal(departureDirection("NEW", "JSQ"), "down");
  assert.equal(departureDirection("GRV", "33S"), "right");
});

test("terminal filter alternatives follow the anchor station and direction", () => {
  const sets = new Set();
  for (const station of Object.keys(stationNames)) {
    for (const direction of ["left", "right", "up", "down"]) {
      const targets = [...terminalsInDirection(station, direction)].sort();
      if (targets.length > 1) sets.add(targets.join("+"));
    }
  }
  assert.deepEqual([...sets].sort(), [
    "33S+HOB",
    "33S+WTC",
    "HOB+JSQ",
    "HOB+NWK",
    "JSQ+NWK",
    "JSQ+WTC",
  ]);
  assert.deepEqual([...terminalsInDirection("EXP", "right")], ["WTC"]);
  assert.deepEqual([...terminalsInDirection("NEW", "right")], ["33S"]);
});

test("special filter labels name terminal sets independent of direction and ordering", () => {
  assert.equal(
    directionFilterName("right", terminalsInDirection("GRV", "right")),
    "NY-bound",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("WTC", "left")),
    "NJ-bound",
  );
  assert.equal(
    directionFilterName("down", terminalsInDirection("14S", "down")),
    "NJ-bound",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("CHR", "left")),
    "NJ-bound",
  );
  assert.equal(
    directionFilterName("right", new Set(["WTC", "33S"])),
    "NY-bound",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("GRV", "left")),
    "Westbound",
  );
  assert.equal(
    directionFilterName("up", terminalsInDirection("NEW", "up")),
    "Northbound",
  );
  assert.equal(
    directionFilterName("down", terminalsInDirection("NEW", "down")),
    "Southbound",
  );
});
