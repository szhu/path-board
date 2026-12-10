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

export const routes = [
  ["NWK", "HAR", "JSQ", "GRV", "EXP", "WTC"],
  ["HOB", "NEW", "EXP", "WTC"],
  ["JSQ", "GRV", "NEW", "CHR", "09S", "14S", "23S", "33S"],
  ["HOB", "CHR", "09S", "14S", "23S", "33S"],
];

export function departureDirection(station, target, route = null) {
  if (station === target || !Object.hasOwn(stationNames, station)) return;
  const directions = new Set();
  for (const stops of route ? [route] : routes) {
    const from = stops.indexOf(station);
    const to = stops.indexOf(target);
    if (from < 0 || to < 0 || from === to) continue;
    const forward = to > from;
    const next = stops[from + (forward ? 1 : -1)];
    const inNewYork = Object.hasOwn(stationGroups["New York"], station);
    const nextInNewYork = Object.hasOwn(stationGroups["New York"], next);

    if (station === "NEW" && next === "GRV") directions.add("down");
    else if (inNewYork !== nextInNewYork)
      directions.add(nextInNewYork ? "right" : "left");
    else if (inNewYork) directions.add(forward ? "up" : "down");
    else if (stops[0] === "HOB") directions.add(forward ? "down" : "up");
    else directions.add(forward ? "right" : "left");
  }
  if (directions.size === 1) return directions.values().next().value;
}

export function adjacentStations(code) {
  const adjacent = new Set();
  for (const route of routes) {
    const index = route.indexOf(code);
    if (index < 0) continue;
    if (index > 0) adjacent.add(route[index - 1]);
    if (index + 1 < route.length) adjacent.add(route[index + 1]);
  }
  return [...adjacent].sort((a, b) =>
    stationNames[a].localeCompare(stationNames[b]),
  );
}
