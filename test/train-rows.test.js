import assert from "node:assert/strict";
import test from "node:test";
import { compareDepartures } from "../src/train-rows.js";

test("departures with unusable display fields sort last in source order", () => {
  const rows = [
    { arrivesAt: 30, color: "#000000", name: "A" },
    { arrivesAt: 10, color: "#000000", name: "" },
    { arrivesAt: 20, color: "#000000", name: "B" },
    { arrivesAt: 5, color: null, name: "C" },
    { arrivesAt: null, color: "#000000", name: "D" },
  ];
  assert.deepEqual([...rows].sort(compareDepartures), [
    rows[2],
    rows[0],
    rows[1],
    rows[3],
    rows[4],
  ]);
});
