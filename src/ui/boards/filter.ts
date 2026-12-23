import type { Departure } from "../../transit/departures.ts";
import type { Heading } from "../../transit/path.ts";
import {
  directionFilterDiffers,
  directionFilterName,
  directionNames,
  matchesDirectedServices,
  servicesInDirection,
  stationNames,
} from "../../transit/stations.ts";

export interface Filter {
  anchor: string;
  heading: Heading | "";
  mode: "terminal" | "direction";
  terminal: string;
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
