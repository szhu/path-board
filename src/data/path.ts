export type Heading = "down" | "up" | "left" | "right";

export const stationGroups: [string, [string, string][]][] = [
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

// Exact GTFS platform and station IDs and stop names from stops.txt.
export const gtfsStations = {
  "09S": { ids: ["781734", "781735", "place_09S"], name: "9th Street" },
  "14S": { ids: ["781736", "781737", "place_14S"], name: "14th Street" },
  "23S": { ids: ["781738", "781739", "place_23S"], name: "23rd Street" },
  "33S": { ids: ["781740", "781742", "place_33S"], name: "33rd Street" },
  "CHR": { ids: ["781732", "781733", "place_CHR"], name: "Christopher Street" },
  "EXP": { ids: ["781730", "781731", "place_EXP"], name: "Exchange Place" },
  "GRV": { ids: ["781726", "781727", "place_GRV"], name: "Grove Street" },
  "HAR": { ids: ["781720", "781721", "place_HAR"], name: "Harrison" },
  "HOB": { ids: ["781743", "781744", "place_HOB"], name: "Hoboken" },
  "JSQ": {
    ids: ["781722", "781723", "781724", "781725", "place_JSQ"],
    name: "Journal Square",
  },
  "NEW": { ids: ["781728", "781729", "place_NEW"], name: "Newport" },
  "NWK": { ids: ["781718", "781719", "place_NWK"], name: "Newark" },
  "WTC": { ids: ["781747", "781750", "place_WTC"], name: "World Trade Center" },
};

export const lineDefinitions = [
  {
    color: "#d93a30",
    scheduleId: "RED",
    scheduleName: "RED",
    stops: ["NWK", "HAR", "JSQ", "GRV", "EXP", "WTC"],
  },
  {
    color: "#65c100",
    scheduleId: "GRE",
    scheduleName: "GRE",
    stops: ["HOB", "NEW", "EXP", "WTC"],
  },
  {
    color: "#ff9900",
    scheduleId: "YEL",
    scheduleName: "YEL",
    stops: ["JSQ", "GRV", "NEW", "CHR", "09S", "14S", "23S", "33S"],
  },
  {
    color: "#4d92fb",
    scheduleId: "BLU",
    scheduleName: "BLU",
    stops: ["HOB", "CHR", "09S", "14S", "23S", "33S"],
  },
  {
    components: ["BLU", "YEL"],
    scheduleId: "ATW",
    scheduleName: "ATW",
    stops: ["JSQ", "GRV", "NEW", "HOB", "CHR", "09S", "14S", "23S", "33S"],
    via: "HOB",
  },
];

// Physical edge headings. The optional fourth value overrides the reverse
// heading.
export const edgeHeadings: [string, string, Heading, Heading?][] = [
  ["NWK", "HAR", "right"],
  ["HAR", "JSQ", "right"],
  ["JSQ", "GRV", "right"],
  ["GRV", "EXP", "right"],
  ["EXP", "WTC", "right"],
  ["HOB", "NEW", "down"],
  ["NEW", "EXP", "down"],
  ["GRV", "NEW", "right", "down"],
  ["NEW", "CHR", "right"],
  ["CHR", "09S", "up"],
  ["09S", "14S", "up"],
  ["14S", "23S", "up"],
  ["23S", "33S", "up"],
  ["HOB", "CHR", "right"],
];

export const alertStationAliases: Record<string, string> = {
  "33": "33S",
  "33RD": "33S",
  "HOBOKEN": "HOB",
};

export const timeZone = "America/New_York";

export const terminalSetNames: Record<string, string> = {
  "33S+WTC": "New York-bound",
  "HOB+JSQ": "New Jersey-bound",
  "HOB+NWK": "New Jersey-bound",
};
