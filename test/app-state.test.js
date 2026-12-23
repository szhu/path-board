import assert from "node:assert/strict";
import test from "node:test";
import { parseDepartures } from "../src/queries/query-departures.ts";
import {
  createAppState,
  emptyInput,
  reduceAppState,
} from "../src/ui/app/app-state.ts";
import { normalizeFilter } from "../src/ui/boards/filter.ts";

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
    filter: normalizeFilter("NWK", "left", "GRV", "terminal"),
  });
  assert.equal(filtered.boards[0].notice, "No matching trains.");
  assert.equal(filtered.boards[0].trains.length, 0);
  assert.equal(initial.boards[0].trains.length, 1);
});
