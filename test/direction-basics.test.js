import assert from "node:assert/strict";
import test from "node:test";
import { departureDirection } from "../src/transit/stations.ts";

// Preserve: We just want ones going towards the same cardinal direction.
test("different terminals in the same direction from Christopher Street", () => {
  assert.equal(departureDirection("CHR", "HOB"), "left");
  assert.equal(departureDirection("CHR", "JSQ"), "left");
});

// Preserve: Consider Grove → Newport eastbound but Newport → Grove southbound.
test("direction does not have to reverse symmetrically between stations", () => {
  assert.equal(departureDirection("GRV", "NEW"), "right");
  assert.equal(departureDirection("NEW", "GRV"), "down");
});
