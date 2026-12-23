import type { AlertEvent } from "./alerts.ts";
import type { Heading } from "./data/path.ts";
import type { Departure, DepartureFeed } from "./departure-types.ts";
import type { Timetable } from "./schedule.ts";
import { alertTargets } from "./alerts.ts";
import { projectBoard } from "./board-model.ts";
import { corroboratedLines } from "./schedule.ts";
import {
  directionFilterDiffers,
  directionFilterName,
  directionNames,
  matchesDirectedServices,
  servicesInDirection,
  stationNames,
} from "./stations.ts";
import { predictionDisclaimer } from "./train-rows.ts";

export interface Filter {
  anchor: string;
  heading: Heading | "";
  mode: "terminal" | "direction";
  terminal: string;
}

export interface AppInput {
  alerts: AlertEvent[] | undefined;
  alertsFailed: boolean;
  data: DepartureFeed | undefined;
  failed: boolean;
  filter: Filter;
  now: number;
  openAlerts: boolean;
  refreshing: boolean;
  reloading: boolean;
  selection: string[];
  timetable: Timetable | undefined;
}

export function emptyInput(now: number): AppInput {
  return {
    alerts: undefined,
    alertsFailed: false,
    data: undefined,
    failed: false,
    filter: { anchor: "", heading: "", mode: "terminal", terminal: "" },
    now,
    openAlerts: false,
    refreshing: false,
    reloading: false,
    selection: [],
    timetable: undefined,
  };
}

export function normalizeFilter(
  terminal: string | null | undefined,
  heading: string | null | undefined,
  anchor: string | null | undefined,
  mode: Filter["mode"],
): Filter {
  const target =
    terminal && Object.hasOwn(stationNames, terminal) ? terminal : "";
  const station =
    target && anchor && Object.hasOwn(stationNames, anchor) ? anchor : "";
  const direction = heading;
  return {
    anchor: station,
    heading:
      target && direction && Object.hasOwn(directionNames, direction)
        ? (direction as Heading)
        : "",
    mode,
    terminal: target,
  };
}

export function filterServices(filter: Filter) {
  return servicesInDirection(filter.anchor, filter.heading);
}

export function filtersByDirection(filter: Filter) {
  return filter.mode === "direction" && filterServices(filter).length > 0;
}

// Preserve: Tap a terminal stop to filter for it across all shown boards.
export function matchesFilter(filter: Filter, train: Departure) {
  return filtersByDirection(filter)
    ? matchesDirectedServices(filterServices(filter), train.target, train.line)
    : train.target === filter.terminal;
}

export type BoardProjection = ReturnType<typeof projectBoard> & {
  code: string;
};

export type AppModel = ReturnType<typeof projectApp>;

export function filterDetails(filter: Filter, selection: string[]) {
  // Preserve: The filter is basically for line + direction. One is no longer
  // always a subset of the other.
  const services = filterServices(filter);
  const byDirection = filter.mode === "direction" && services.length > 0;
  return {
    byDirection,
    label: filter.terminal
      ? byDirection && filter.heading
        ? directionFilterName(
            filter.heading,
            new Set(services.map((service) => service.target)),
            selection.length > 1 ? filter.anchor : "",
          )
        : stationNames[filter.terminal] + " only"
      : "",
    matches(train: Departure) {
      return byDirection
        ? matchesDirectedServices(services, train.target, train.line)
        : train.target === filter.terminal;
    },
    switchable: directionFilterDiffers(services, filter.terminal, selection),
  };
}

export function projectApp(input: AppInput, previous: BoardProjection[] = []) {
  const targets = alertTargets(input.alerts ?? []);
  const healthyLines = corroboratedLines(
    input.data?.stations,
    input.timetable,
    input.now,
  );
  const filter = filterDetails(input.filter, input.selection);
  const boards = input.selection.map((code) => {
    const old = previous.find((board) => board.code === code);
    return {
      code,
      ...projectBoard({
        alertLines: targets.lines,
        code,
        data: input.data,
        failed: input.failed,
        filterActive: Boolean(input.filter.terminal),
        healthyLines,
        matchesFilter: filter.matches,
        now: input.now,
        previous: old?.departures ?? [],
        previousSignature: old?.mergedSignature,
        timetable: input.timetable,
      }),
    };
  });
  return {
    boards,
    filter,
    input,
    nextChangeAt: Math.min(
      ...healthyLines.values(),
      ...boards.map((board) => board.nextChangeAt),
    ),
    predictionNote: predictionDisclaimer(
      boards.flatMap((board) => board.trains),
    ),
    targets,
  };
}

export function updateApp(model: AppModel, patch: Partial<AppInput>): AppModel {
  return projectApp({ ...model.input, ...patch }, model.boards);
}
