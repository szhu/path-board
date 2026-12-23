import type {
  Departure,
  DepartureStations,
  ScheduledDeparture,
} from "./departures.ts";
import { constants } from "../constants.ts";
import { finite, required } from "../extends/typescript.ts";
import { departedExpiry, predictionExpiry } from "./departures.ts";
import { timeZone } from "./path.ts";

export type Calendar = Partial<
  Record<
    "start_date" | "end_date" | (typeof weekdays)[number],
    string | undefined
  >
>;

export interface TimetableRow {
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

export function matchScheduledDepartures(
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
