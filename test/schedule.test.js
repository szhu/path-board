import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  corroboratedLines,
  parseCSV,
  prepareTimetable,
  supplementDepartures,
  unzipTimetable,
  upcomingScheduled,
} from "../src/schedule.js";

const time = Date.parse("2026-12-12T04:55:00Z"); // 11:55pm Friday ET
function row(target, min, line = "JSQ-33S") {
  return {
    arrivesAt: time + min * 60000,
    color: "#ff9900",
    line,
    name: target,
    target,
  };
}
test("supplement only until four, preserve every live row and avoid duplicates", () => {
  const live = [row("JSQ", 2), row("JSQ", 9)];
  const scheduled = [
    row("JSQ", 1),
    row("JSQ", 7),
    row("HOB", 5, "HOB-33S"),
    row("JSQ", 15),
    row("JSQ", 20),
  ];
  const result = supplementDepartures(
    live,
    scheduled,
    (train) => train.line,
    time,
  );
  assert.deepEqual(result, [live[0], scheduled[2], live[1], scheduled[3]]);
  const many = [1, 2, 3, 4, 5].map((min) => row("JSQ", min));
  assert.deepEqual(
    supplementDepartures(many, scheduled, (train) => train.line, time),
    many,
  );
});
test("GTFS dates, midnight rollover, calendar exception and platform parents", () => {
  const tables = {
    calendar: [
      {
        end_date: "20261231",
        friday: "1",
        service_id: "friday",
        start_date: "20261201",
      },
    ],
    calendar_dates: [
      { date: "20261211", exception_type: "2", service_id: "friday" },
      { date: "20261211", exception_type: "1", service_id: "exception" },
    ],
    stop_times: [
      {
        departure_time: "24:04:00",
        stop_id: "platform",
        stop_sequence: "1",
        trip_id: "a",
      },
      {
        departure_time: "24:12:00",
        stop_id: "hob",
        stop_sequence: "2",
        trip_id: "a",
      },
      {
        departure_time: "24:06:00",
        stop_id: "platform",
        stop_sequence: "1",
        trip_id: "b",
      },
      {
        departure_time: "24:14:00",
        stop_id: "hob",
        stop_sequence: "2",
        trip_id: "b",
      },
    ],
    stops: [
      { stop_id: "parent", stop_name: "Christopher St" },
      {
        parent_station: "parent",
        stop_id: "platform",
        stop_name: "Platform 1",
      },
      { stop_id: "hob", stop_name: "Hoboken Terminal" },
    ],
    trips: [
      { route_id: "BLU", service_id: "friday", trip_id: "a" },
      { route_id: "BLU", service_id: "exception", trip_id: "b" },
    ],
  };
  const timetable = prepareTimetable(tables);
  const result = upcomingScheduled(timetable, "CHR", time);
  assert.equal(result.length, 1);
  assert.equal(result[0].target, "HOB");
  assert.equal(result[0].arrivesAt, Date.parse("2026-12-12T05:06:00Z"));
  assert.equal(result[0].scheduled, true);
  assert.equal(upcomingScheduled(timetable, "HOB", time).length, 0);
});
test("CSV handles quoted commas and doubled quotes", () => {
  assert.deepEqual(parseCSV('a,b\r\n"foo,bar","say ""hello"""\r\n'), [
    { a: "foo,bar", b: 'say "hello"' },
  ]);
});

// Preserve: The matching tolerance is a function of the inter-scheduled-trip
// distance around that time, capped at 30m.
test("scheduled matching is capped at thirty minutes", () => {
  const live = [row("JSQ", 10)];
  const duplicate = row("JSQ", 40);
  const distinct = row("JSQ", 90);
  assert.deepEqual(
    supplementDepartures(
      live,
      [duplicate, distinct],
      (train) => train.line,
      time,
    ),
    [live[0], distinct],
  );
  const outside = { ...duplicate, arrivesAt: duplicate.arrivesAt + 1 };
  assert.deepEqual(
    supplementDepartures(live, [outside], (train) => train.line, time),
    [live[0], outside],
  );
});

test("five-minute headways do not cause a single live row to hide three trips", () => {
  const live = [row("JSQ", 10)];
  const scheduled = [5, 10, 15].map((min) => row("JSQ", min));
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [scheduled[0], live[0], scheduled[2]],
  );
});

test("matching windows adapt to irregular headways and ignore other routes", () => {
  const live = [row("JSQ", 7), row("JSQ", 14)];
  const scheduled = [
    row("JSQ", 5),
    row("JSQ", 8, "HOB-33S"),
    row("JSQ", 10),
    row("JSQ", 20),
  ];
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [live[0], scheduled[1], live[1], scheduled[3]],
  );
});

test("multiple live predictions within one window do not consume another trip", () => {
  const live = [row("JSQ", 9), row("JSQ", 11)];
  const scheduled = [5, 10, 15].map((min) => row("JSQ", min));
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [scheduled[0], ...live, scheduled[2]],
  );
});

test("a past scheduled departure can match but cannot appear as a supplement", () => {
  const live = [row("JSQ", 0)];
  const scheduled = [-1, 3, 8, 13].map((min) => row("JSQ", min));
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [live[0], ...scheduled.slice(1)],
  );
});

test("unknown live ETAs do not suppress scheduled departures on the same line", () => {
  const live = [{ ...row("JSQ", 0), arrivesAt: null }];
  const scheduled = [5, 15, 25, 35].map((min) => row("JSQ", min));
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [...scheduled.slice(0, 3), ...live],
  );
});

test("an overnight train ten minutes late matches its forty-minute-headway scheduled trip", () => {
  const live = [row("33S", 20)];
  const scheduled = [row("33S", 11), row("33S", 51)];
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [live[0], scheduled[1]],
  );
});

test("a departure on the next service day is not limited to 24 hours ahead", () => {
  const timetable = {
    calendars: new Map([
      [
        "saturday",
        {
          end_date: "20261212",
          saturday: "1",
          start_date: "20261212",
        },
      ],
    ]),
    departures: new Map([
      [
        "CHR",
        [
          {
            color: "#ff9900",
            line: "JSQ-33S",
            name: "33rd Street",
            offset: (23 * 60 + 59) * 60_000,
            sequence: "1",
            service: "saturday",
            target: "33S",
            trip: "late",
          },
        ],
      ],
    ]),
    exceptions: new Map(),
  };
  const result = upcomingScheduled(timetable, "CHR", time);
  assert.equal(result.length, 1);
  assert.equal(result[0].arrivesAt, time + (24 * 60 + 4) * 60_000);
});

test("expired departures cannot fill the board or resurrect their matched schedule", () => {
  const live = [row("JSQ", -6), row("HOB", -4), row("JSQ", 8), row("WTC", -5)];
  const scheduled = [
    row("JSQ", 1),
    row("JSQ", 8),
    row("JSQ", 40),
    row("JSQ", 80),
  ];
  // The expired JSQ train suppresses the 1-minute schedule; only visible rows
  // count.
  assert.deepEqual(
    supplementDepartures(live, scheduled, (train) => train.line, time),
    [live[1], live[2], scheduled[2], scheduled[3]],
  );
});

test("a recent timetable match corroborates the entire line until the prediction expires", () => {
  const timetable = {
    calendars: new Map([
      ["friday", { end_date: "20261211", friday: "1", start_date: "20261211" }],
    ]),
    departures: new Map([
      [
        "NEW",
        [
          {
            color: "#ff9900",
            line: "JSQ-33S",
            name: "33rd Street",
            offset: (24 * 60 + 5) * 60_000,
            sequence: "1",
            service: "friday",
            target: "33S",
            trip: "a",
          },
        ],
      ],
    ]),
    exceptions: new Map(),
  };
  const stations = {
    HOB: { departures: [{ ...row("WTC", 20, "HOB-WTC"), updatedAt: time }] },
    NEW: { departures: [{ ...row("33S", 20), updatedAt: time }] },
  };
  const routeOf = (train) => train.line;
  assert.deepEqual(
    [...corroboratedLines(stations, timetable, routeOf, time)],
    [["JSQ-33S", time + 5 * 60_000]],
  );
  assert.equal(
    corroboratedLines(stations, timetable, routeOf, time + 4 * 60_000).has(
      "JSQ-33S",
    ),
    true,
  );
  assert.equal(
    corroboratedLines(stations, timetable, routeOf, time + 5 * 60_000).size,
    0,
  );
  assert.equal(
    corroboratedLines(stations, timetable, () => undefined, time).size,
    0,
  );
  const recentlyDeparted = {
    NEW: { departures: [{ ...row("33S", -4), updatedAt: time - 4 * 60_000 }] },
  };
  assert.deepEqual(
    [...corroboratedLines(recentlyDeparted, timetable, routeOf, time)],
    [["JSQ-33S", time + 60_000]],
  );
  assert.equal(
    corroboratedLines(recentlyDeparted, timetable, routeOf, time + 60_000).size,
    0,
  );
});

test("stored and deflated timetable tables are read from a ZIP archive", async () => {
  const archive = await readFile(
    new URL("./fixtures/timetable.zip", import.meta.url),
  );
  const tables = await unzipTimetable(
    archive.buffer.slice(
      archive.byteOffset,
      archive.byteOffset + archive.byteLength,
    ),
  );
  assert.deepEqual(Object.keys(tables).sort(), [
    "calendar_dates",
    "stop_times",
    "stops",
    "trips",
  ]);
  const timetable = prepareTimetable(tables);
  const departures = upcomingScheduled(
    timetable,
    "CHR",
    Date.parse("2026-12-12T04:55:00Z"),
  );
  assert.equal(departures.length, 1);
  assert.equal(departures[0].target, "HOB");
  assert.equal(departures[0].arrivesAt, Date.parse("2026-12-12T05:06:00Z"));
});
