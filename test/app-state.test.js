import assert from "node:assert/strict";
import test from "node:test";
import { parseDepartures } from "../src/queries/query-departures.ts";
import {
  createAppState,
  emptyInput,
  reduceAppState,
} from "../src/ui/app/app-state.ts";
import {
  groupTrainRows,
  showDirectionHeaders,
} from "../src/ui/boards/board-state.ts";
import { filterForSelection, stationFilter } from "../src/ui/boards/filter.ts";

test("state transitions preserve previous state and reconcile train identities", () => {
  const now = Date.parse("2026-12-01T15:00:00Z");
  const data = parseDepartures(
    {
      results: [
        {
          consideredStation: "GRV",
          destinations: [
            {
              messages: [
                {
                  headSign: "World Trade Center",
                  lastUpdated: new Date(now).toISOString(),
                  lineColor: "D93A30",
                  secondsToArrival: 120,
                  target: "WTC",
                },
              ],
            },
          ],
        },
      ],
    },
    now,
  );
  const initial = createAppState({
    ...emptyInput(now),
    data,
    selection: ["GRV"],
  });
  const later = reduceAppState(initial, { now: now + 121000 });
  assert.equal(initial.boards[0].trains[0].departed, false);
  assert.equal(later.boards[0].trains[0].departed, true);
  assert.equal(
    later.boards[0].trains[0].rowKey,
    initial.boards[0].trains[0].rowKey,
  );
  const filtered = reduceAppState(initial, {
    filter: stationFilter(["NWK"]),
  });
  assert.equal(filtered.boards[0].notice, "No matching trains.");
  assert.equal(filtered.boards[0].trains.length, 0);
  assert.equal(initial.boards[0].trains.length, 1);
});

test("an active filter hides direction headers only when every board has at most one visible heading", () => {
  const board = (...directions) => ({
    groups: groupTrainRows(directions.map((direction) => ({ direction }))),
  });
  const east = board("right", "right");
  const north = board("up");
  const mixed = board("up", "down");
  const empty = board();
  assert(showDirectionHeaders([east, north], false));
  assert(!showDirectionHeaders([east, north, empty], true));
  assert(showDirectionHeaders([east, mixed], true));
});

test("changing From preserves a reachable To without needing live predictions", () => {
  const filter = stationFilter(["WTC"]);
  assert.deepEqual(filterForSelection(filter, ["EXP"]), filter);
  assert.deepEqual(filterForSelection(filter, ["CHR"]), { kind: "any" });
  assert.deepEqual(filterForSelection(filter, ["WTC"]), { kind: "any" });
  assert.deepEqual(filterForSelection(filter, ["NEW", "HOB"]), filter);
  assert.deepEqual(filterForSelection(filter, []), filter);
});
