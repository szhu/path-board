import type { Departure } from "../../transit/departures.ts";
import type { Heading } from "../../transit/path.ts";
import {
  canTravelDirectly,
  directionFilterName,
  directionNames,
  matchesDirectedServices,
  servesDestination,
  servicesInDirection,
} from "../../transit/stations.ts";

export type Filter =
  | { kind: "any" }
  | { kind: "stations"; stops: string[] }
  | { anchor: string; heading: Heading; kind: "direction" };

export function stationFilter(stops: string[]): Filter {
  return stops.length ? { kind: "stations", stops } : { kind: "any" };
}

export function directionFilter(anchor: string, heading: string): Filter {
  return Object.hasOwn(directionNames, heading) &&
    servicesInDirection(anchor, heading).length
    ? { anchor, heading: heading as Heading, kind: "direction" }
    : { kind: "any" };
}

// Preserve: Changing From should clear To if there is no possible direct route
// between any of the selected stations, independently of the current feed.
export function filterForSelection(
  filter: Filter,
  selection: string[],
): Filter {
  if (filter.kind === "direction") return { kind: "any" };
  if (filter.kind === "stations" && selection.length)
    return selection.some((from) =>
      filter.stops.some((to) => canTravelDirectly(from, to)),
    )
      ? filter
      : { kind: "any" };
  return filter;
}

// Preserve: Selecting a direction filters for the services traveling in that
// direction from the station whose direction header was selected.
export function matchesFilter(
  filter: Filter,
  train: Departure,
  station: string,
) {
  switch (filter.kind) {
    case "any":
      return true;
    case "stations":
      return filter.stops.some((stop) =>
        servesDestination(station, stop, train.target, train.line),
      );
    case "direction":
      return matchesDirectedServices(
        servicesInDirection(filter.anchor, filter.heading),
        train.target,
        train.line,
      );
  }
}

export function directionLabel(filter: Filter, selection: string[]) {
  return filter.kind === "direction"
    ? directionFilterName(
        filter.heading,
        new Set(
          servicesInDirection(filter.anchor, filter.heading).map(
            (service) => service.target,
          ),
        ),
        selection.length > 1 ? filter.anchor : "",
      )
    : "";
}
