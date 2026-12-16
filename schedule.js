import { constants } from "./constants.js";
import { departedExpiry, predictionExpiry } from "./countdown.js";
import { gtfsStations, timeZone } from "./data/path.js";
import { lines, stationNames } from "./stations.js";
import { compareDepartures } from "./train-rows.js";

// Read only the timetable tables we use. GTFS is a standard ZIP archive.
const tablesNeeded = new Set([
  "stops",
  "trips",
  "stop_times",
  "calendar",
  "calendar_dates",
  "routes",
]);

export async function unzipTimetable(buffer) {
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
  const tables = {};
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
      .replace(/\.txt$/, "");
    pos += 46 + nameLen + extraLen + commentLen;
    if (!tablesNeeded.has(name)) continue;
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

export function parseCSV(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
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
        .map((r) => Object.fromEntries(header.map((key, i) => [key, r[i]])))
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

function unambiguousMatch(...candidates) {
  const matches = new Set(
    candidates.filter((candidate) => candidate !== undefined),
  );
  if (matches.size === 1) return matches.values().next().value;
}

function serviceTime(string) {
  const [, hours, minutes, seconds] =
    /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(string ?? "") ?? [];
  return (+hours * 3600 + +minutes * 60 + +seconds) * 1000;
}

export function prepareTimetable(tables) {
  if (
    !tables.stops?.length ||
    !tables.trips?.length ||
    !tables.stop_times?.length ||
    (!tables.calendar?.length && !tables.calendar_dates?.length)
  )
    throw Error("Incomplete PATH timetable");
  const stops = new Map(tables.stops.map((stop) => [stop.stop_id, stop]));
  const codeForStop = (id) => {
    const stop = stops.get(id);
    const parentId = stop?.parent_station;
    return unambiguousMatch(
      stationByStopId.get(id),
      stationByStopName.get(stop?.stop_name),
      stationByStopId.get(parentId),
      stationByStopName.get(stops.get(parentId)?.stop_name),
    );
  };
  const routeNames = new Map(
    (tables.routes ?? []).map((route) => [
      route.route_id,
      route.route_short_name,
    ]),
  );
  const lineForRoute = (id) =>
    unambiguousMatch(
      lineByScheduleId.get(id),
      lineByScheduleName.get(routeNames.get(id)),
    );
  const trips = new Map(
    tables.trips.map((trip) => [trip.trip_id, { ...trip, times: [] }]),
  );
  for (const time of tables.stop_times)
    trips.get(time.trip_id)?.times.push(time);
  const departures = new Map(
    Object.keys(stationNames).map((code) => [code, []]),
  );
  for (const trip of trips.values()) {
    const line = lineForRoute(trip.route_id);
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
      departures.get(code).push({
        color: line.color,
        line: line.code,
        name,
        offset,
        sequence: time.stop_sequence,
        service: trip.service_id,
        target,
        trip: trip.trip_id,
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
];
function serviceDates(now) {
  const parts = Object.fromEntries(
    dayFormat.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const today = Date.UTC(+parts.year, +parts.month - 1, +parts.day);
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
      ? (sign === "-" ? -1 : 1) * (+offsetHours * 60 + +offsetMinutes)
      : 0;
    return {
      key,
      start: +date - minutes * 60000,
      weekday: weekdays[date.getUTCDay()],
    };
  });
}
function active(timetable, service, date) {
  const exception = timetable.exceptions.get(service + "/" + date.key);
  if (exception) return exception === "1";
  const cal = timetable.calendars.get(service);
  return (
    !!cal &&
    cal.start_date <= date.key &&
    date.key <= cal.end_date &&
    cal[date.weekday] === "1"
  );
}

export function upcomingScheduled(timetable, station, now, from = now) {
  if (!timetable) return [];
  const rows = timetable.departures.get(station) ?? [];
  const out = [];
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

function matchScheduledDepartures(live, scheduled) {
  // A prediction belongs to its nearest compatible scheduled trip, within the
  // cap. The midpoint between two trips separates their matching windows.
  const matched = new Set();
  const matches = new Map();
  for (const train of live) {
    if (!train.line || !Number.isFinite(train.arrivesAt)) continue;
    let nearest;
    let distance = Infinity;
    for (const candidate of scheduled) {
      if (train.target !== candidate.target || train.line !== candidate.line)
        continue;
      const difference = Math.abs(train.arrivesAt - candidate.arrivesAt);
      if (
        difference < distance ||
        (difference === distance &&
          matched.has(nearest) &&
          !matched.has(candidate))
      ) {
        nearest = candidate;
        distance = difference;
      }
    }
    if (distance <= constants.scheduleMatchMs) {
      matched.add(nearest);
      matches.set(train, nearest);
    }
  }

  return matches;
}

function corroborationExpiry(train) {
  return Math.min(departedExpiry(train), predictionExpiry(train));
}

// Preserve: The simplest way is per line: did any upcoming or recent train on
// this line get matched to the timetable?
export function corroboratedLines(stations, timetable, now) {
  const healthyUntil = new Map();
  if (!timetable) return healthyUntil;
  for (const [code, station] of Object.entries(stations ?? {})) {
    const live = station.departures.filter(
      (train) =>
        train.line &&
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
  live,
  scheduled,
  now,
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
