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
