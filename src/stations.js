export const stationGroups = {
  "New Jersey": {
    EXP: "Exchange Place",
    GRV: "Grove Street",
    HAR: "Harrison",
    HOB: "Hoboken",
    JSQ: "Journal Square",
    NEW: "Newport",
    NWK: "Newark",
  },
  "New York": {
    "09S": "9th Street",
    "14S": "14th Street",
    "23S": "23rd Street",
    "33S": "33rd Street",
    "CHR": "Christopher Street",
    "WTC": "World Trade Center",
  },
};

export const stationNames = {
  ...stationGroups["New Jersey"],
  ...stationGroups["New York"],
};

// Regular services define the map; the overnight service follows existing
// edges.
export const lines = [
  {
    color: "#d93a30",
    scheduleId: "RED",
    stops: ["NWK", "HAR", "JSQ", "GRV", "EXP", "WTC"],
  },
  { color: "#63aa13", scheduleId: "GRE", stops: ["HOB", "NEW", "EXP", "WTC"] },
  {
    color: "#ff9900",
    scheduleId: "YEL",
    stops: ["JSQ", "GRV", "NEW", "CHR", "09S", "14S", "23S", "33S"],
  },
  {
    color: "#4d92fb",
    scheduleId: "BLU",
    stops: ["HOB", "CHR", "09S", "14S", "23S", "33S"],
  },
  {
    color: "#4d92fb,#ff9900",
    components: ["BLU", "YEL"],
    scheduleId: "ATW",
    stops: ["JSQ", "GRV", "NEW", "HOB", "CHR", "09S", "14S", "23S", "33S"],
    via: "HOB",
  },
].map((line) => {
  const ends = [line.stops[0], line.stops.at(-1)];
  return {
    ...line,
    code: ends.join("-") + (line.via ? " VIA " + line.via : ""),
    ends,
  };
});

export const routes = lines
  .filter((line) => !line.via)
  .map((line) => line.stops);

// One graph, derived from the routes, shared by the map, drag and persistence.
export function routeEdges(route) {
  return route.slice(1).map((stop, i) => [route[i], stop]);
}

const adjacency = new Map(
  Object.keys(stationNames).map((code) => [code, new Set()]),
);
for (const route of routes)
  for (const [a, b] of routeEdges(route)) {
    adjacency.get(a).add(b);
    adjacency.get(b).add(a);
  }

export function adjacentStations(code) {
  return [...(adjacency.get(code) ?? [])];
}

// Preserve: Allow dragging to select as many stations as possible as long as
// they are in a line and adjacent.
export function validStationPath(path) {
  return (
    Array.isArray(path) &&
    path.length > 0 &&
    new Set(path).size === path.length &&
    path.every(
      (code, i) =>
        adjacency.has(code) && (!i || adjacency.get(path[i - 1]).has(code)),
    )
  );
}

// When the pointer jumps over stops, fill only an unambiguous shortest path.
function shortestPath(from, to, excluded = []) {
  if (!adjacency.has(from) || !adjacency.has(to)) return null;
  const queue = [[from]],
    blocked = new Set(excluded);
  let best;
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i],
      last = path.at(-1);
    if (best && path.length > best.length) break;
    if (last === to) {
      if (best) return null;
      best = path;
    } else {
      for (const next of adjacentStations(last)) {
        if (!blocked.has(next) && !path.includes(next))
          queue.push([...path, next]);
      }
    }
  }
  return best ?? null;
}

export function extendStationRange(current, target) {
  const index = current.indexOf(target);
  if (index >= 0) return current.slice(0, index + 1);
  const next = shortestPath(current.at(-1), target, current.slice(0, -1));
  return next ? [...current, ...next.slice(1)] : null;
}

// Preserve: Separate stations with an en dash like a range, and only show the
// ends of the range.
export function setRangeLabel(
  container,
  codes,
  idle = "Choose a station",
  animatePart,
) {
  const [first, dash, last] = container.children;
  const range = codes.length > 1;
  const values = [
    stationNames[codes[0]] ?? idle,
    range ? " – " : "",
    range ? stationNames[codes.at(-1)] : "",
  ];
  for (const [i, part] of [first, dash, last].entries()) {
    part.hidden = !values[i];
    if (part.textContent !== values[i]) {
      if (animatePart) animatePart(part, values[i]);
      else part.textContent = values[i];
    }
  }
  container.title = values.join("");
}

// Direction belongs to a directed physical edge, not to its service line.
function edgeDirection(from, to) {
  const ny = (code) => Object.hasOwn(stationGroups["New York"], code);
  if (ny(from) !== ny(to)) return ny(to) ? "right" : "left";
  if (ny(from)) {
    const order = routes[3];
    return order.indexOf(to) > order.indexOf(from) ? "up" : "down";
  }
  const coast = ["HOB", "NEW", "EXP"];
  if (coast.includes(from) && coast.includes(to))
    return coast.indexOf(to) > coast.indexOf(from) ? "down" : "up";
  if (from === "NEW" && to === "GRV") return "down";
  const order = ["NWK", "HAR", "JSQ", "GRV", "NEW", "EXP"];
  return order.indexOf(to) > order.indexOf(from) ? "right" : "left";
}

export function departureDirection(station, target, route = null) {
  if (station === target || !Object.hasOwn(stationNames, station)) return;
  const directions = new Set();
  for (const stops of route ? [route] : lines.map((line) => line.stops)) {
    const from = stops.indexOf(station),
      to = stops.indexOf(target);
    if (from < 0 || to < 0 || from === to) continue;
    directions.add(edgeDirection(station, stops[from + Math.sign(to - from)]));
  }
  if (directions.size === 1) return directions.values().next().value;
}

const directedServices = lines.flatMap((route) =>
  route.ends.map((target) => ({
    line: route.code,
    stops: route.stops,
    target,
  })),
);

export function servicesAtStation(station) {
  return directedServices.filter(
    (service) => service.target !== station && service.stops.includes(station),
  );
}

export function servicesInDirection(station, direction) {
  if (!Object.hasOwn(directionNames, direction)) return [];
  return servicesAtStation(station).filter(
    (service) =>
      departureDirection(station, service.target, service.stops) === direction,
  );
}

export function matchesDirectedServices(services, target, line) {
  const service = directedServices.find(
    (service) => service.line === line && service.target === target,
  );
  // Preserve: If there are unrecognized lines they should still show up.
  return !service || services.includes(service);
}

export function directionFilterDiffers(services, target, stations) {
  return (
    services.length > 0 &&
    stations
      .flatMap(servicesAtStation)
      .some(
        (service) => services.includes(service) !== (service.target === target),
      )
  );
}

// Display names only: direction remains the filter's source of truth.
export const directionNames = {
  down: "Southbound",
  left: "Westbound",
  right: "Eastbound",
  up: "Northbound",
};

const terminalSetNames = {
  "33S+WTC": "New York-bound",
  "HOB+JSQ": "New Jersey-bound",
  "HOB+NWK": "New Jersey-bound",
};

export function directionFilterName(direction, terminals, anchor) {
  const name = terminalSetNames[[...terminals].sort().join("+")];
  if (name) return name + " only";
  const heading = directionNames[direction];
  return anchor ? heading + " from " + stationNames[anchor] : heading + " only";
}
