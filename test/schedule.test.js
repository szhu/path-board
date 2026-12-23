import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  parseCSV,
  prepareTimetable,
  unzipTimetable,
} from "../src/queries/query-timetable.ts";
import { lineCodeForColor } from "../src/transit/stations.ts";
import {
  corroboratedLines,
  upcomingScheduled,
} from "../src/transit/timetable.ts";
import { supplementDepartures } from "../src/ui/boards/board-state.ts";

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
  const result = supplementDepartures(live, scheduled, time);
  assert.deepEqual(result, [live[0], scheduled[2], live[1], scheduled[3]]);
  const many = [1, 2, 3, 4, 5].map((min) => row("JSQ", min));
  assert.deepEqual(supplementDepartures(many, scheduled, time), many);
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
        stop_id: "781743",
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
        departure_time: "24:08:00",
        stop_id: "unknown",
        stop_sequence: "2",
        trip_id: "b",
      },
      {
        departure_time: "24:14:00",
        stop_id: "781743",
        stop_sequence: "3",
        trip_id: "b",
      },
    ],
    stops: [
      { stop_id: "place_CHR", stop_name: "Christopher St" },
      {
        parent_station: "place_CHR",
        stop_id: "platform",
        stop_name: "Platform 1",
      },
      { stop_id: "781743", stop_name: "Hoboken Terminal" },
      { stop_id: "unknown", stop_name: "Newport Terminal" },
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
  assert.equal(upcomingScheduled(timetable, "NEW", time).length, 0);
});
test("GTFS stops match by exact ID or exact name, but never conflicting evidence", () => {
  const stops = [
    { stop_id: "renamed-platform", stop_name: "Newport" },
    { stop_id: "781743", stop_name: "New platform label" },
    { stop_id: "781728", stop_name: "Journal Square" },
    { stop_id: "unknown", stop_name: "Grove Street extension" },
    {
      parent_station: "place_NEW",
      stop_id: "parent-conflict",
      stop_name: "Christopher Street",
    },
    { stop_id: "781740", stop_name: "33rd Street" },
  ];
  const timetable = prepareTimetable({
    calendar: [{ service_id: "friday" }],
    stop_times: stops.map((stop, i) => ({
      departure_time: "24:10:00",
      stop_id: stop.stop_id,
      stop_sequence: String(i + 1),
      trip_id: "a",
    })),
    stops,
    trips: [{ route_id: "ATW", service_id: "friday", trip_id: "a" }],
  });
  assert.deepEqual(
    [...timetable.departures.entries()]
      .filter(([, departures]) => departures.length)
      .map(([code]) => code),
    ["NEW", "HOB"],
  );
});

test("GTFS routes match by exact ID or exact short name, but never conflicting evidence", () => {
  const routes = [
    { route_id: "YEL", route_short_name: "new-label" },
    { route_id: "renumbered", route_short_name: "YEL" },
    { route_id: "ATW", route_short_name: "ATW" },
    { route_id: "BLU", route_short_name: "YEL" },
    { route_id: "unknown", route_short_name: "YEL extra" },
  ];
  const trips = routes.map((route) => ({
    route_id: route.route_id,
    service_id: "friday",
    trip_id: route.route_id,
  }));
  const timetable = prepareTimetable({
    calendar: [{ service_id: "friday" }],
    routes,
    stop_times: trips.flatMap((trip) => [
      {
        departure_time: "24:10:00",
        stop_id: "781728",
        stop_sequence: "1",
        trip_id: trip.trip_id,
      },
      {
        departure_time: "24:20:00",
        stop_id: "781740",
        stop_sequence: "2",
        trip_id: trip.trip_id,
      },
    ]),
    stops: [
      { stop_id: "781728", stop_name: "Newport" },
      { stop_id: "781740", stop_name: "33rd Street" },
    ],
    trips,
  });
  assert.deepEqual(
    timetable.departures
      .get("NEW")
      .map((departure) => [departure.trip, departure.line]),
    [
      ["YEL", "JSQ-33S"],
      ["renumbered", "JSQ-33S"],
      ["ATW", "JSQ-33S VIA HOB"],
    ],
  );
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
  assert.deepEqual(supplementDepartures(live, [duplicate, distinct], time), [
    live[0],
    distinct,
  ]);
  const outside = { ...duplicate, arrivesAt: duplicate.arrivesAt + 1 };
  assert.deepEqual(supplementDepartures(live, [outside], time), [
    live[0],
    outside,
  ]);
});

test("five-minute headways do not cause a single live row to hide three trips", () => {
  const live = [row("JSQ", 10)];
  const scheduled = [5, 10, 15].map((min) => row("JSQ", min));
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    scheduled[0],
    live[0],
    scheduled[2],
  ]);
});

test("matching windows adapt to irregular headways and ignore other routes", () => {
  const live = [row("JSQ", 7), row("JSQ", 14)];
  const scheduled = [
    row("JSQ", 5),
    row("JSQ", 8, "HOB-33S"),
    row("JSQ", 10),
    row("JSQ", 20),
  ];
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    live[0],
    scheduled[1],
    live[1],
    scheduled[3],
  ]);
});

test("multiple live predictions within one window do not consume another trip", () => {
  const live = [row("JSQ", 9), row("JSQ", 11)];
  const scheduled = [5, 10, 15].map((min) => row("JSQ", min));
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    scheduled[0],
    ...live,
    scheduled[2],
  ]);
});

test("a past scheduled departure can match but cannot appear as a supplement", () => {
  const live = [row("JSQ", 0)];
  const scheduled = [-1, 3, 8, 13].map((min) => row("JSQ", min));
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    live[0],
    ...scheduled.slice(1),
  ]);
});

test("unknown live ETAs do not suppress scheduled departures on the same line", () => {
  const live = [{ ...row("JSQ", 0), arrivesAt: null }];
  const scheduled = [5, 15, 25, 35].map((min) => row("JSQ", min));
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    ...scheduled.slice(0, 3),
    ...live,
  ]);
});

// Preserve: The line must be an exact color match for it to replace the
// scheduled row.
test("only an exact recognized line color can replace a scheduled departure", () => {
  const direct = row("33S", 10);
  const via = {
    ...row("33S", 10, "JSQ-33S VIA HOB"),
    color: "#4d92fb,#ff9900",
  };
  const liveWithColor = (color) => ({
    ...row("33S", 10),
    color,
    line: lineCodeForColor(color),
  });
  for (const color of [null, "#abcdef", "#ff9901"]) {
    const live = liveWithColor(color);
    assert.deepEqual(
      supplementDepartures([live], [direct, via], time),
      color ? [live, direct, via] : [direct, via, live],
    );
  }
  const live = liveWithColor("#ff9900");
  assert.deepEqual(supplementDepartures([live], [direct, via], time), [
    live,
    via,
  ]);
  const combined = liveWithColor("#ff9900,#4d92fb");
  assert.deepEqual(supplementDepartures([combined], [direct, via], time), [
    combined,
    direct,
  ]);
});

test("an overnight train ten minutes late matches its forty-minute-headway scheduled trip", () => {
  const live = [row("33S", 20)];
  const scheduled = [row("33S", 11), row("33S", 51)];
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    live[0],
    scheduled[1],
  ]);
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
  assert.deepEqual(supplementDepartures(live, scheduled, time), [
    live[1],
    live[2],
    scheduled[2],
    scheduled[3],
  ]);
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
  assert.deepEqual(
    [...corroboratedLines(stations, timetable, time)],
    [["JSQ-33S", time + 5 * 60_000]],
  );
  assert.equal(
    corroboratedLines(stations, timetable, time + 4 * 60_000).has("JSQ-33S"),
    true,
  );
  assert.equal(
    corroboratedLines(stations, timetable, time + 5 * 60_000).size,
    0,
  );
  assert.equal(
    corroboratedLines(
      {
        NEW: {
          departures: [{ ...stations.NEW.departures[0], line: undefined }],
        },
      },
      timetable,
      time,
    ).size,
    0,
  );
  const recentlyDeparted = {
    NEW: { departures: [{ ...row("33S", -4), updatedAt: time - 4 * 60_000 }] },
  };
  assert.deepEqual(
    [...corroboratedLines(recentlyDeparted, timetable, time)],
    [["JSQ-33S", time + 60_000]],
  );
  assert.equal(
    corroboratedLines(recentlyDeparted, timetable, time + 60_000).size,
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

test("missing stop sequence preserves the existing source-order fallback", () => {
  const timetable = prepareTimetable({
    calendar: [
      {
        end_date: "20261231",
        friday: "1",
        service_id: "s",
        start_date: "20261201",
      },
    ],
    stop_times: [
      { departure_time: "23:57:00", stop_id: "781726", trip_id: "trip" },
      {
        departure_time: "24:00:00",
        stop_id: "781747",
        stop_sequence: "2",
        trip_id: "trip",
      },
    ],
    stops: [{ stop_id: "781726" }, { stop_id: "781747" }],
    trips: [{ route_id: "RED", service_id: "s", trip_id: "trip" }],
  });
  assert.equal(
    upcomingScheduled(timetable, "GRV", time)[0].tripId,
    "20261211:trip:undefined",
  );
});

test("missing stop sequences retain source ordering; incomplete calendar bounds do not activate service", () => {
  const tables = {
    calendar: [
      {
        end_date: "20261231",
        friday: "1",
        service_id: "friday",
        start_date: "20261201",
      },
    ],
    stop_times: [
      { departure_time: "24:06:00", stop_id: "place_CHR", trip_id: "a" },
      { departure_time: "24:14:00", stop_id: "781743", trip_id: "a" },
    ],
    stops: [
      { stop_id: "place_CHR", stop_name: "Christopher St" },
      { stop_id: "781743", stop_name: "Hoboken Terminal" },
    ],
    trips: [{ route_id: "BLU", service_id: "friday", trip_id: "a" }],
  };
  tables.stop_times[0].stop_sequence = null;
  tables.stop_times[0].unused = { futureField: true };
  const result = upcomingScheduled(prepareTimetable(tables), "CHR", time);
  assert.equal(result.length, 1);
  assert.equal(result[0].target, "HOB");
  delete tables.calendar[0].start_date;
  assert.deepEqual(
    upcomingScheduled(prepareTimetable(tables), "CHR", time),
    [],
  );
});
