import { z } from "zod";
import type {
  Departure,
  DepartureStations,
  ScheduledDeparture,
} from "./departure-types.ts";
import { finite, required } from "./invariants.ts";

const optionalString = z.string().optional().catch(undefined);
const stopSchema = z.object({
  parent_station: optionalString,
  stop_id: optionalString,
  stop_name: optionalString,
});
const tripSchema = z.object({
  route_id: optionalString,
  service_id: optionalString,
  trip_id: optionalString,
});
const stopTimeSchema = z.object({
  departure_time: optionalString,
  pickup_type: optionalString,
  stop_id: optionalString,
  stop_sequence: optionalString,
  trip_id: optionalString,
});
const calendarSchema = z.object({
  end_date: optionalString,
  friday: optionalString,
  monday: optionalString,
  saturday: optionalString,
  service_id: optionalString,
  start_date: optionalString,
  sunday: optionalString,
  thursday: optionalString,
  tuesday: optionalString,
  wednesday: optionalString,
});
const exceptionSchema = z.object({
  date: optionalString,
  exception_type: optionalString,
  service_id: optionalString,
});
const routeSchema = z.object({
  route_id: optionalString,
  route_short_name: optionalString,
});
const timetableSchema = z.object({
  calendar: z.array(calendarSchema).optional(),
  calendar_dates: z.array(exceptionSchema).optional(),
  routes: z.array(routeSchema).optional(),
  stop_times: z.array(stopTimeSchema),
  stops: z.array(stopSchema),
  trips: z.array(tripSchema),
});
type Calendar = z.infer<typeof calendarSchema>;
type RawTrip = z.infer<typeof tripSchema>;
type StopTime = z.infer<typeof stopTimeSchema>;
type CsvRow = Record<string, string | undefined>;
type Tables = Record<string, CsvRow[] | undefined>;
interface TimetableRow {
  color: string;
  line: string;
  name: string;
  offset: number;
  sequence: string | undefined;
  service: string | undefined;
  target: string;
  trip: string | undefined;
}

export interface Timetable {
  calendars: Map<string | undefined, Calendar>;
  departures: Map<string, TimetableRow[]>;
  exceptions: Map<string, string | undefined>;
}

interface ServiceDate {
  key: string;
  start: number;
  weekday: (typeof weekdays)[number];
}
import { constants } from "./constants.ts";
import { departedExpiry, predictionExpiry } from "./countdown.ts";
import { gtfsStations, timeZone } from "./data/path.ts";
import { lines, stationNames } from "./stations.ts";
import { compareDepartures } from "./train-rows.ts";

// Read only the timetable tables we use. GTFS is a standard ZIP archive.
const tablesNeeded = new Set([
  "stops",
  "trips",
  "stop_times",
  "calendar",
  "calendar_dates",
  "routes",
]);

export async function unzipTimetable(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (
    end >= Math.max(0, buffer.byteLength - 65557) &&
    view.getUint32(end, true) !== 0x06054b50
  )
    end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50)
    throw Error("Invalid timetable ZIP");
  const count = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  const tables: Tables = {};
  for (let i = 0; i < count; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50)
      throw Error("Invalid ZIP directory");
    const method = view.getUint16(pos + 10, true),
      size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true),
      extraLen = view.getUint16(pos + 30, true),
      commentLen = view.getUint16(pos + 32, true);
    const offset = view.getUint32(pos + 42, true);
    const name = decoder
      .decode(bytes.subarray(pos + 46, pos + 46 + nameLen))
      .split("/")
      .at(-1)
      ?.replace(/\.txt$/, "");
    pos += 46 + nameLen + extraLen + commentLen;
    if (!name || !tablesNeeded.has(name)) continue;
    if (view.getUint32(offset, true) !== 0x04034b50)
      throw Error("Invalid ZIP entry");
    const start =
      offset +
      30 +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true);
    const compressed = bytes.slice(start, start + size);
    const content =
      method === 0
        ? compressed
        : method === 8
          ? await new Response(
              new Blob([compressed])
                .stream()
                .pipeThrough(new DecompressionStream("deflate-raw")),
            ).arrayBuffer()
          : null;
    if (!content) throw Error("Unsupported ZIP compression");
    tables[name] = parseCSV(decoder.decode(content));
  }
  return tables;
}

export function parseCSV(text: string): CsvRow[] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = required(text[i]);
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") field += ch;
  }

  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  const header = rows.shift();
  return header
    ? rows
        .filter((r) => r.length === header.length)
        .map((r) =>
          Object.fromEntries(header.map((key, i) => [key, required(r[i])])),
        )
    : [];
}

// Preserve: Build a mapping for both stations and routes to both IDs and exact
// names, and match if either matches.
const stationByStopId = new Map(
  Object.entries(gtfsStations).flatMap(([code, { ids }]) =>
    ids.map((id) => [id, code]),
  ),
);
const stationByStopName = new Map(
  Object.entries(gtfsStations).map(([code, { name }]) => [name, code]),
);
const lineByScheduleId = new Map(lines.map((line) => [line.scheduleId, line]));
const lineByScheduleName = new Map(
  lines.map((line) => [line.scheduleName, line]),
);

function unambiguousMatch<T>(...candidates: (T | undefined)[]) {
  const matches = new Set(
    candidates.filter((candidate) => candidate !== undefined),
  );
  if (matches.size === 1) return matches.values().next().value;
}

function serviceTime(string: string | undefined) {
  const [, hours, minutes, seconds] =
    /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(string ?? "") ?? [];
  return (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
}

export function prepareTimetable(input: unknown): Timetable {
  const parsed = timetableSchema.safeParse(input);
  if (!parsed.success)
    throw new Error("Incomplete PATH timetable", { cause: parsed.error });
  const tables = parsed.data;
  if (
    !tables.stops.length ||
    !tables.trips.length ||
    !tables.stop_times.length ||
    ((tables.calendar?.length ?? 0) === 0 &&
      (tables.calendar_dates?.length ?? 0) === 0)
  )
    throw Error("Incomplete PATH timetable");

  const stops = new Map(tables.stops.map((stop) => [stop.stop_id, stop]));
  const codeForStop = (id: string | undefined) => {
    const stop = stops.get(id);
    const parentId = stop?.parent_station;
    return unambiguousMatch(
      id === undefined ? undefined : stationByStopId.get(id),
      stationByStopName.get(stop?.stop_name ?? ""),
      stationByStopId.get(parentId ?? ""),
      stationByStopName.get(stops.get(parentId)?.stop_name ?? ""),
    );
  };

  const routeNames = new Map(
    (tables.routes ?? []).map((route) => [
      route.route_id,
      route.route_short_name,
    ]),
  );
  const lineForRoute = (id: string | undefined) =>
    unambiguousMatch(
      lineByScheduleId.get(id ?? ""),
      lineByScheduleName.get(routeNames.get(id) ?? ""),
    );

  const trips = new Map<
    string | undefined,
    { record: RawTrip; times: StopTime[] }
  >(tables.trips.map((trip) => [trip.trip_id, { record: trip, times: [] }]));
  for (const time of tables.stop_times)
    trips.get(time.trip_id)?.times.push(time);

  const departures = new Map<string, TimetableRow[]>(
    Object.keys(stationNames).map((code) => [code, []]),
  );
  for (const trip of trips.values()) {
    const line = lineForRoute(trip.record.route_id);
    if (!line) continue;
    trip.times.sort(
      (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence),
    );
    const target = codeForStop(trip.times.at(-1)?.stop_id);
    if (!target) continue;
    for (const time of trip.times.slice(0, -1)) {
      const code = codeForStop(time.stop_id),
        offset = serviceTime(time.departure_time);
      if (
        !code ||
        code === target ||
        !Number.isFinite(offset) ||
        time.pickup_type === "1"
      )
        continue;
      const name =
        stationNames[target] +
        (line.via ? " via " + stationNames[line.via] : "");
      required(departures.get(code)).push({
        color: line.color,
        line: line.code,
        name,
        offset,
        sequence: time.stop_sequence,
        service: trip.record.service_id,
        target,
        trip: trip.record.trip_id,
      });
    }
  }

  if (![...departures.values()].some((rows) => rows.length))
    throw Error("Unrecognized PATH timetable");

  const calendars = new Map(
    (tables.calendar ?? []).map((row) => [row.service_id, row]),
  );
  const exceptions = new Map(
    (tables.calendar_dates ?? []).map((row) => [
      row.service_id + "/" + row.date,
      row.exception_type,
    ]),
  );
  return { calendars, departures, exceptions };
}

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  day: "2-digit",
  month: "2-digit",
  timeZone,
  year: "numeric",
});
const offsetFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  timeZone,
  timeZoneName: "longOffset",
});
const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

function serviceDates(now: number) {
  const parts = Object.fromEntries(
    dayFormat.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const today = Date.UTC(
    Number(parts["year"]),
    Number(parts["month"]) - 1,
    Number(parts["day"]),
  );
  return [-1, 0, 1].map((delta) => {
    const date = new Date(today + delta * 86400000);
    const key = date.toISOString().slice(0, 10).replaceAll("-", "");
    // 17:00 UTC is midday in New York in both standard and daylight time.
    const offset = offsetFormat
      .formatToParts(new Date(+date + 17 * 3600000))
      .find((p) => p.type === "timeZoneName")?.value;
    const [, sign, offsetHours, offsetMinutes] =
      /GMT([+-])(\d\d):(\d\d)/.exec(offset ?? "") ?? [];
    // GTFS time is measured from local noon minus twelve hours, including DST
    // transitions.
    const minutes = sign
      ? (sign === "-" ? -1 : 1) *
        (Number(offsetHours) * 60 + Number(offsetMinutes))
      : 0;
    return {
      key,
      start: +date - minutes * 60000,
      weekday: required(weekdays[date.getUTCDay()]),
    };
  });
}

function active(
  timetable: Timetable,
  service: string | undefined,
  date: ServiceDate,
) {
  const exception = timetable.exceptions.get(service + "/" + date.key);
  if (exception) return exception === "1";
  const cal = timetable.calendars.get(service);
  return (
    !!cal &&
    cal.start_date !== undefined &&
    cal.start_date <= date.key &&
    cal.end_date !== undefined &&
    date.key <= cal.end_date &&
    cal[date.weekday] === "1"
  );
}

export function upcomingScheduled(
  timetable: Timetable | undefined,
  station: string,
  now: number,
  from = now,
): ScheduledDeparture[] {
  if (!timetable) return [];
  const rows = timetable.departures.get(station) ?? [];
  const out: ScheduledDeparture[] = [];
  for (const date of serviceDates(now))
    for (const row of rows) {
      const arrivesAt = date.start + row.offset;
      if (arrivesAt < from || !active(timetable, row.service, date)) continue;
      out.push({
        arrivesAt,
        color: row.color,
        line: row.line,
        name: row.name,
        scheduled: true,
        target: row.target,
        tripId: date.key + ":" + row.trip + ":" + row.sequence,
      });
    }
  return out.sort((a, b) => a.arrivesAt - b.arrivesAt);
}

function matchScheduledDepartures(
  live: Departure[],
  scheduled: ScheduledDeparture[],
) {
  // A prediction belongs to its nearest compatible scheduled trip, within the
  // cap. The midpoint between two trips separates their matching windows.
  const matched = new Set<ScheduledDeparture>();
  const matches = new Map<Departure, ScheduledDeparture>();
  for (const train of live) {
    if (!train.line || !finite(train.arrivesAt)) continue;
    let nearest: ScheduledDeparture | undefined;
    let distance = Infinity;
    for (const candidate of scheduled) {
      if (train.target !== candidate.target || train.line !== candidate.line)
        continue;
      const difference = Math.abs(train.arrivesAt - candidate.arrivesAt);
      if (
        difference < distance ||
        (difference === distance &&
          nearest !== undefined &&
          matched.has(nearest) &&
          !matched.has(candidate))
      ) {
        nearest = candidate;
        distance = difference;
      }
    }

    if (nearest && distance <= constants.scheduleMatchMs) {
      matched.add(nearest);
      matches.set(train, nearest);
    }
  }

  return matches;
}

function corroborationExpiry(train: Departure) {
  return Math.min(departedExpiry(train), predictionExpiry(train));
}

// Preserve: The simplest way is per line: did any upcoming or recent train on
// this line get matched to the timetable?
export function corroboratedLines(
  stations: DepartureStations | undefined,
  timetable: Timetable | undefined,
  now: number,
) {
  const healthyUntil = new Map<string, number>();
  if (!timetable) return healthyUntil;
  for (const [code, station] of Object.entries(stations ?? {})) {
    const live = (station?.departures ?? []).filter(
      (train) =>
        Boolean(train.line) &&
        Number.isFinite(train.updatedAt) &&
        now < corroborationExpiry(train),
    );
    if (!live.length) continue;
    const scheduled = upcomingScheduled(
      timetable,
      code,
      now,
      now - 2 * constants.scheduleMatchMs,
    );
    for (const [train, candidate] of matchScheduledDepartures(
      live,
      scheduled,
    )) {
      healthyUntil.set(
        candidate.line,
        Math.max(
          healthyUntil.get(candidate.line) ?? -Infinity,
          corroborationExpiry(train),
        ),
      );
    }
  }
  return healthyUntil;
}

// Expired live predictions stay eligible for timetable matching but are not
// displayed.

// Preserve: Bring in scheduled departures when they differ meaningfully from
// the live ones. Fill up until 4 per station.
export function supplementDepartures(
  live: Departure[],
  scheduled: ScheduledDeparture[],
  now: number,
  limit = constants.scheduledRowMinimum,
) {
  const visible = live.filter((train) => now < departedExpiry(train));
  const count = Math.max(0, limit - visible.length);
  if (!count) return visible;

  const matched = new Set(matchScheduledDepartures(live, scheduled).values());
  const extras = scheduled
    .filter(
      (candidate) => candidate.arrivesAt >= now && !matched.has(candidate),
    )
    .slice(0, count);
  return [...visible, ...extras].sort(compareDepartures);
}
