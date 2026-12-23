import type { AlertLevel } from "./alerts.ts";
import type {
  Departure,
  DepartureFeed,
  KeyedDeparture,
} from "./departure-types.ts";
import type { Timetable } from "./schedule.ts";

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

export type TrainRow = ReturnType<typeof projectBoard>["trains"][number];

import { lineAlertLevel } from "./alerts.ts";
import { constants } from "./constants.ts";
import { countdown, predictionExpiry } from "./countdown.ts";
import { supplementDepartures, upcomingScheduled } from "./schedule.ts";
import { departureDirection, lines } from "./stations.ts";
import { matchTrainRows } from "./train-rows.ts";

export function projectBoard({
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
  return { departures, mergedSignature, nextChangeAt, notice, trains };
}
