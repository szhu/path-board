export const stationGroups = [
  [
    "New Jersey",
    [
      ["NWK", "Newark"],
      ["HAR", "Harrison"],
      ["JSQ", "Journal Square"],
      ["GRV", "Grove Street"],
      ["EXP", "Exchange Place"],
      ["NEW", "Newport"],
      ["HOB", "Hoboken"],
    ],
  ],
  [
    "New York",
    [
      ["WTC", "World Trade Center"],
      ["CHR", "Christopher Street"],
      ["09S", "9th Street"],
      ["14S", "14th Street"],
      ["23S", "23rd Street"],
      ["33S", "33rd Street"],
    ],
  ],
];

export const stationNames = Object.fromEntries(
  stationGroups.flatMap(([, stations]) => stations),
);

const routes = [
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
