import assert from "node:assert/strict";
import test from "node:test";
import { parseDepartures } from "../src/queries/query-departures.ts";

test("ingestion keeps usable fields and unusable rows for known stations", () => {
  const checkedAt = Date.parse("2026-12-01T15:00:00Z");
  const result = parseDepartures(
    {
      results: [
        null,
        { consideredStation: "BOGUS", destinations: [] },
        { consideredStation: "HOB", destinations: "bad" },
        {
          consideredStation: "GRV",
          destinations: [
            null,
            { messages: "bad" },
            {
              messages: [
                null,
                { headSign: 42, lineColor: "D93A30", target: "WTC" },
                {
                  headSign: "World Trade Center",
                  lastUpdated: new Date(checkedAt).toISOString(),
                  lineColor: "D93A30",
                  secondsToArrival: "120",
                  target: "WTC",
                },
              ],
            },
          ],
        },
      ],
    },
    checkedAt,
  );
  assert.deepEqual(Object.keys(result.stations), ["HOB", "GRV"]);
  assert.deepEqual(result.stations.HOB.departures, []);
  const rows = result.stations.GRV.departures;
  assert.equal(rows.length, 3);
  assert.equal(rows[0].arrivesAt, checkedAt + 120000);
  assert.equal(rows[1].arrivesAt, null);
  assert.equal(rows[2].color, "#d93a30");
  assert.equal(rows[2].name, "");
});

test("ingestion rejects malformed feed containers", () => {
  for (const value of [null, [], {}, { results: null }])
    assert.throws(() => parseDepartures(value, 0), /Invalid PATH response/);
});
