import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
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
  const result = supplementDepartures(live, scheduled, (train) => train.line);
  assert.deepEqual(result, [live[0], scheduled[2], live[1], scheduled[3]]);
  const many = [1, 2, 3, 4, 5].map((min) => row("JSQ", min));
  assert.equal(
    supplementDepartures(many, scheduled, (train) => train.line),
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
