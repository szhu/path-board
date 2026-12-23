import type { AlertLevel } from "../../transit/alerts.ts";
import type {
  Departure,
  DepartureFeed,
  ScheduledDeparture,
} from "../../transit/departures.ts";
import type { Timetable } from "../../transit/timetable.ts";
import type { KeyedDeparture } from "./train-rows.ts";
import { constants } from "../../constants.ts";
import { lineAlertLevel } from "../../transit/alerts.ts";
import {
  compareDepartures,
  departedExpiry,
  predictionExpiry,
} from "../../transit/departures.ts";
import { departureDirection, lines } from "../../transit/stations.ts";
import {
  matchScheduledDepartures,
  upcomingScheduled,
} from "../../transit/timetable.ts";
import { countdown } from "./countdown.ts";
import { matchTrainRows } from "./train-rows.ts";

interface BoardInput {
  alertLines: Map<string, AlertLevel>;
  code: string;
  data: DepartureFeed | undefined;
  failed: boolean;
  filterActive: boolean;
  healthyLines: Map<string, number>;
  matchesFilter: (train: Departure) => boolean;
  now: number;
  previous: KeyedDeparture[];
  previousSignature: string | undefined;
  timetable: Timetable | undefined;
}

type RowDirection = ReturnType<typeof departureDirection>;

export function groupTrainRows<Row extends { direction: RowDirection }>(
  rows: Row[],
) {
  // Keep group order consistent when live predictions change.
  const headings = ["right", "down", "up", "left", undefined] as const;
  return headings
    .map((heading) => ({
      heading,
      rows: rows.filter((row) => row.direction === heading),
    }))
    .filter((group) => group.rows.length);
}

export type TrainRow = ReturnType<typeof createBoardState>["trains"][number];

export function createBoardState({
  alertLines,
  code,
  data,
  failed,
  filterActive,
  healthyLines,
  matchesFilter,
  now,
  previous,
  previousSignature,
  timetable,
}: BoardInput) {
  let nextChangeAt = Infinity;
  const station = data?.stations[code];
  const live = (station?.departures ?? []).filter(
    (train) => !filterActive || matchesFilter(train),
  );
  // Include recently elapsed timetable entries for matching, not display. A
  // live prediction just before now can still match one of these trips.
  const scheduled = upcomingScheduled(
    timetable,
    code,
    now,
    now - 2 * constants.scheduleMatchMs,
  ).filter((train) => !filterActive || matchesFilter(train));
  const merged = supplementDepartures(live, scheduled, now);
  const mergedSignature = JSON.stringify(merged);
  const departures =
    previousSignature === mergedSignature
      ? previous
      : matchTrainRows(previous, merged);
  const trains = departures.map((train) => {
    const line = train.line;
    const alertLevel = lineAlertLevel(line, alertLines);
    const { minutes, departed, nextChange } = countdown(train, now);
    nextChangeAt = Math.min(nextChangeAt, nextChange);
    return {
      alert: alertLevel ? { level: alertLevel, line } : undefined,
      // Preserve: Keep rows getting aged out but show that they are getting
      // aged out by saying Left or Departed.
      departed,
      direction: departureDirection(
        code,
        train.target,
        lines.find((item) => item.code === line)?.stops,
      ),
      minutes,
      rowKey: String(train.rowKey),
      station: code,
      train,
      unconfirmed: train.scheduled
        ? line === undefined || !healthyLines.has(line)
        : now >= predictionExpiry(train),
    };
  });
  let notice = "";
  if (!trains.length && !data && !failed) notice = "Connecting to PATH…";
  else if (!trains.length && (!station || failed))
    notice = "Live predictions unavailable.";
  else if (!trains.length)
    notice = filterActive ? "No matching trains." : "No upcoming trains.";
  return {
    code,
    departures,
    groups: groupTrainRows(trains),
    mergedSignature,
    nextChangeAt,
    notice,
    trains,
  };
}

// Expired live predictions stay eligible for timetable matching but are not
// displayed.
//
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

export type BoardState = ReturnType<typeof createBoardState>;

// Preserve: Hide the direction headers when To is selected and every displayed
// board has at most one direction. Animate this change.
export function showDirectionHeaders(
  boards: BoardState[],
  filterActive: boolean,
) {
  return !filterActive || boards.some((board) => board.groups.length > 1);
}
