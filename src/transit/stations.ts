import type { Heading } from "./path.ts";
import { required } from "../extends/typescript.ts";
import {
  edgeHeadings,
  lineDefinitions,
  stationGroups,
  terminalSetNames,
} from "./path.ts";

export { stationGroups };

export const stationEntries = stationGroups.flatMap(([, stations]) => stations);

export const stationNames: Record<string, string> =
  Object.fromEntries(stationEntries);

// Regular services define the map; the combined service follows existing edges.
export const lines = lineDefinitions.map((line) => {
  const ends = [required(line.stops[0]), required(line.stops.at(-1))];
  return {
    ...line,
    code: ends.join("-") + (line.via ? " VIA " + line.via : ""),
    color:
      line.color ??
      required(line.components)
        .map(
          (id) =>
            required(lineDefinitions.find((item) => item.scheduleId === id))
              .color,
        )
        .join(","),
    ends,
  };
});

export const routes = lines
  .filter((line) => !line.via)
  .map((line) => line.stops);

function colorKey(color: string | null | undefined) {
  return color?.split(",").sort().join(",");
}
const lineByColor = new Map(
  lines.map((line) => [colorKey(line.color), line.code]),
);

export function lineCodeForColor(color: string | null | undefined) {
  return lineByColor.get(colorKey(color));
}

// One graph, derived from the routes, shared by the map, drag and persistence.
export function routeEdges(route: string[]): [string, string][] {
  return route.slice(1).map((stop, i) => [required(route[i]), stop]);
}

const adjacency = new Map(
  Object.keys(stationNames).map((code) => [code, new Set<string>()]),
);
for (const route of routes)
  for (const [a, b] of routeEdges(route)) {
    required(adjacency.get(a)).add(b);
    required(adjacency.get(b)).add(a);
  }

export function adjacentStations(code: string | undefined) {
  return [...(code === undefined ? [] : (adjacency.get(code) ?? []))];
}

// Preserve: Allow dragging to select as many stations as possible as long as
// they are in a line and adjacent.
export function validStationPath(path: unknown): path is string[] {
  return (
    Array.isArray(path) &&
    path.length > 0 &&
    new Set(path).size === path.length &&
    path.every(
      (code, i) =>
        adjacency.has(code) && (!i || adjacency.get(path[i - 1])?.has(code)),
    )
  );
}

const oppositeHeading: Record<Heading, Heading> = {
  down: "up",
  left: "right",
  right: "left",
  up: "down",
};
const headings = new Map<string, Heading>(
  edgeHeadings.flatMap(
    ([a, b, forward, reverse = oppositeHeading[forward]]) => [
      [a + "/" + b, forward],
      [b + "/" + a, reverse],
    ],
  ),
);

export function departureDirection(
  station: string,
  target: string | null,
  route: string[] | null = null,
) {
  if (
    target === null ||
    station === target ||
    !Object.hasOwn(stationNames, station)
  )
    return;
  const directions = new Set<Heading | undefined>();
  for (const stops of route ? [route] : lines.map((line) => line.stops)) {
    const from = stops.indexOf(station),
      to = stops.indexOf(target);
    if (from < 0 || to < 0 || from === to) continue;
    directions.add(
      headings.get(station + "/" + stops[from + Math.sign(to - from)]),
    );
  }
  if (directions.size === 1) return directions.values().next().value;
}

export interface DirectedService {
  line: string;
  stops: string[];
  target: string;
}

const directedServices: DirectedService[] = lines.flatMap((line) =>
  line.ends.map((target) => ({ line: line.code, stops: line.stops, target })),
);

export function servicesAtStation(station: string) {
  return directedServices.filter(
    (service) => service.target !== station && service.stops.includes(station),
  );
}

export function servicesInDirection(station: string, direction: string) {
  if (!Object.hasOwn(directionNames, direction)) return [];
  return servicesAtStation(station).filter(
    (service) =>
      departureDirection(station, service.target, service.stops) === direction,
  );
}

export function matchesDirectedServices(
  services: DirectedService[],
  target: string | null,
  line: string | undefined,
) {
  const service = directedServices.find(
    (service) => service.line === line && service.target === target,
  );
  // Preserve: If there are unrecognized lines they should still show up.
  return !service || services.includes(service);
}

// Display names only: direction remains the filter's source of truth.
export const directionNames = {
  down: "Southbound",
  left: "Westbound",
  right: "Eastbound",
  up: "Northbound",
};

export function directionFilterName(
  direction: Heading,
  terminals: Iterable<string>,
  anchor: string,
) {
  const name = terminalSetNames[[...terminals].sort().join("+")];
  if (name) return name + " only";
  const heading = directionNames[direction];
  return anchor ? heading + " from " + stationNames[anchor] : heading + " only";
}

// A stop is reachable only when the train runs past it in the advertised
// direction.
export function servesDestination(
  station: string,
  destination: string,
  target: string | null,
  line: string | undefined,
) {
  if (!target || station === destination) return false;
  const routes = lines.filter((service) =>
    line ? service.code === line : service.ends.includes(target),
  );
  return routes.some((route) => {
    const stops = route.stops;
    const from = stops.indexOf(station);
    const to = stops.indexOf(destination);
    const end = stops.indexOf(target);
    return (
      from >= 0 &&
      to >= 0 &&
      end >= 0 &&
      ((from < to && to <= end) || (end <= to && to < from))
    );
  });
}

export function canTravelDirectly(from: string, to: string) {
  return (
    from !== to &&
    lines.some((line) => line.stops.includes(from) && line.stops.includes(to))
  );
}
