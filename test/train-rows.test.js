import assert from "node:assert/strict";
import test from "node:test";
import { compareDepartures } from "../src/transit/departures.ts";
import {
  matchTrainRows,
  predictionDisclaimer,
  rowOrderChanged,
} from "../src/ui/boards/train-rows.ts";

function row(seconds, target = "WTC", color = "red") {
  return {
    arrivesAt: seconds === null ? null : seconds * 1000,
    color,
    target,
  };
}

// Preserve: It is okay if the order ends up flipping after matching. Start by
// matching the closest one. Then match the second closest pair. Keep on doing
// that up until there are no matches within a certain tolerance.
test("closest pairs match first even when the row order flips", () => {
  const previous = matchTrainRows([], [row(100), row(140)]);
  const incoming = matchTrainRows(previous, [row(135), row(150)]);
  assert.deepEqual(
    incoming.map((train) => train.rowKey),
    [previous[1].rowKey, previous[0].rowKey],
  );
});

test("each old row matches at most one new row", () => {
  const previous = matchTrainRows([], [row(100)]);
  const incoming = matchTrainRows(previous, [row(110), row(100)]);
  assert.equal(incoming[1].rowKey, previous[0].rowKey);
  assert.notEqual(incoming[0].rowKey, previous[0].rowKey);
});

test("the one-minute cap applies to absolute predictions in either direction", () => {
  const previous = matchTrainRows([], [row(100), row(400), row(700)]);
  const incoming = matchTrainRows(previous, [row(160), row(340), row(761)]);
  assert.equal(incoming[0].rowKey, previous[0].rowKey);
  assert.equal(incoming[1].rowKey, previous[1].rowKey);
  assert.notEqual(incoming[2].rowKey, previous[2].rowKey);
});

test("different destinations, route colors and unavailable times do not match", () => {
  const previous = matchTrainRows([], [row(100), row(null)]);
  const incoming = matchTrainRows(previous, [
    row(100, "HOB"),
    row(100, "WTC", "green"),
    row(null),
  ]);
  assert.ok(
    incoming.every(
      (train) => !previous.some((old) => old.rowKey === train.rowKey),
    ),
  );
});

test("equal differences are deterministic in input order", () => {
  const previous = matchTrainRows([], [row(100), row(120)]);
  const incoming = matchTrainRows(previous, [row(110)]);
  assert.equal(incoming[0].rowKey, previous[0].rowKey);
});

test("the same timetable trip ID matches first, regardless of time difference", () => {
  const scheduled = (seconds, tripId) => ({
    ...row(seconds),
    scheduled: true,
    tripId,
  });
  const previous = matchTrainRows([], [scheduled(100, "a"), row(200)]);
  const next = matchTrainRows(previous, [scheduled(500, "a"), row(105)]);
  assert.equal(next[0].rowKey, previous[0].rowKey);
  assert.notEqual(next[1].rowKey, previous[0].rowKey);
});

// Preserve: Ignore the trip IDs of the merged ones, so that they get matched by
// closest time instead.
test("scheduled and live rows match by time rather than inferred trip ID", () => {
  const scheduled = { ...row(100), scheduled: true, tripId: "a" };
  const previous = matchTrainRows([], [scheduled]);
  const live = { ...row(140), tripId: "a" };
  const next = matchTrainRows(previous, [live]);
  assert.equal(next[0].rowKey, previous[0].rowKey);
  const delayed = matchTrainRows(previous, [{ ...live, arrivesAt: 200_000 }]);
  assert.notEqual(delayed[0].rowKey, previous[0].rowKey);
  assert.equal(matchTrainRows(next, [scheduled])[0].rowKey, next[0].rowKey);
});

test("a shared canonical line matches across different live and timetable colors", () => {
  const previous = matchTrainRows([], [{ ...row(100), line: "NWK-WTC" }]);
  const incoming = matchTrainRows(previous, [
    {
      ...row(120, "WTC", "#d93a30"),
      line: "NWK-WTC",
      scheduled: true,
      tripId: "a",
    },
  ]);
  assert.equal(incoming[0].rowKey, previous[0].rowKey);
});

test("row animation depends on structure rather than changed predictions", () => {
  const previous = [
    { arrivesAt: 100, rowKey: 1 },
    { arrivesAt: 200, rowKey: 2 },
  ];
  assert.equal(
    rowOrderChanged(previous, [
      { arrivesAt: 120, rowKey: 1 },
      { arrivesAt: 210, rowKey: 2 },
    ]),
    false,
  );
  assert.equal(rowOrderChanged(previous, [...previous].reverse()), true);
  assert.equal(rowOrderChanged(previous, previous.slice(1)), true);
  assert.equal(rowOrderChanged(previous, [...previous, { rowKey: 3 }]), true);
  assert.equal(rowOrderChanged(previous, [{ rowKey: 1 }, { rowKey: 3 }]), true);
});

test("prediction disclaimer only describes types of dimmed rows actually displayed", () => {
  const scheduled = { train: { scheduled: true }, unconfirmed: true };
  const live = { train: {}, unconfirmed: true };
  const scheduleNote =
    "Some lines have no recent predictions matching the schedule. Their scheduled departures are dimmed.";
  assert.equal(predictionDisclaimer([]), "");
  assert.equal(
    predictionDisclaimer([{ ...scheduled, unconfirmed: false }]),
    "",
  );
  assert.equal(predictionDisclaimer([scheduled]), scheduleNote);
  assert.equal(
    predictionDisclaimer([live]),
    "Old live predictions are dimmed.",
  );
  assert.equal(
    predictionDisclaimer([scheduled, live]),
    scheduleNote + " Old live predictions are also dimmed.",
  );
});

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
