import assert from "node:assert/strict";
import test from "node:test";
import {
  adjacentStations,
  departureDirection,
  directionFilterDiffers,
  directionFilterName,
  lineCodeForColor,
  lines,
  matchesDirectedServices,
  servicesAtStation,
  servicesInDirection,
  stationNames,
  validStationPath,
} from "../src/transit/stations.ts";
import { extendStationRange } from "../src/ui/map/map-gesture.ts";

function terminalsInDirection(station, direction) {
  return new Set(
    servicesInDirection(station, direction).map((service) => service.target),
  );
}

test("all physical edges are shared, undirected, including overnight service", () => {
  for (const line of lines) {
    assert(validStationPath(line.stops));
    assert(validStationPath([...line.stops].reverse()));
    for (const [i, code] of line.stops.entries()) {
      if (i) assert(adjacentStations(code).includes(line.stops[i - 1]));
    }
  }
  assert(!validStationPath(["NEW", "WTC"]));
  assert(!validStationPath(["NEW", "HOB", "NEW"]));
});
test("cross-line drags, reverse and backtracking", () => {
  assert.deepEqual(extendStationRange(["NEW", "HOB"], "CHR"), [
    "NEW",
    "HOB",
    "CHR",
  ]);
  assert.deepEqual(extendStationRange(["CHR", "HOB"], "NEW"), [
    "CHR",
    "HOB",
    "NEW",
  ]);
  assert.deepEqual(extendStationRange(["NEW", "HOB", "CHR"], "HOB"), [
    "NEW",
    "HOB",
  ]);
  assert.deepEqual(extendStationRange(["33S"], "CHR"), [
    "33S",
    "23S",
    "14S",
    "09S",
    "CHR",
  ]);
  assert.deepEqual(extendStationRange(["NEW", "EXP"], "GRV"), [
    "NEW",
    "EXP",
    "GRV",
  ]);
  assert.equal(extendStationRange(["HOB"], "GRV")?.at(-1), "GRV");
});
test("direction at tapped station defines the global terminal set", () => {
  assert.deepEqual([...terminalsInDirection("CHR", "left")].sort(), [
    "HOB",
    "JSQ",
  ]);
  assert.deepEqual([...terminalsInDirection("14S", "down")].sort(), [
    "HOB",
    "JSQ",
  ]);
  assert.equal(departureDirection("CHR", "JSQ"), "left");
  assert.equal(departureDirection("14S", "JSQ"), "down");
  assert.equal(departureDirection("NEW", "JSQ"), "down");
  assert.equal(departureDirection("GRV", "33S"), "right");
});

test("terminal filter alternatives follow the anchor station and direction", () => {
  const sets = new Set();
  for (const station of Object.keys(stationNames)) {
    for (const direction of ["left", "right", "up", "down"]) {
      const targets = [...terminalsInDirection(station, direction)].sort();
      if (targets.length > 1) sets.add(targets.join("+"));
    }
  }
  assert.deepEqual([...sets].sort(), [
    "33S+HOB",
    "33S+WTC",
    "HOB+JSQ",
    "HOB+NWK",
    "JSQ+NWK",
    "JSQ+WTC",
  ]);
  assert.deepEqual([...terminalsInDirection("EXP", "right")], ["WTC"]);
  assert.deepEqual([...terminalsInDirection("NEW", "right")], ["33S"]);
});

test("special filter labels name terminal sets independent of direction and ordering", () => {
  assert.equal(
    directionFilterName("right", terminalsInDirection("GRV", "right")),
    "New York-bound only",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("WTC", "left")),
    "New Jersey-bound only",
  );
  assert.equal(
    directionFilterName("down", terminalsInDirection("14S", "down")),
    "New Jersey-bound only",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("CHR", "left")),
    "New Jersey-bound only",
  );
  assert.equal(
    directionFilterName("right", new Set(["WTC", "33S"])),
    "New York-bound only",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("GRV", "left")),
    "Westbound only",
  );
  assert.equal(
    directionFilterName("up", terminalsInDirection("NEW", "up")),
    "Northbound only",
  );
  assert.equal(
    directionFilterName("down", terminalsInDirection("NEW", "down")),
    "Southbound only",
  );
});

test("cardinal direction labels identify the anchor in a multi-station view", () => {
  assert.equal(
    directionFilterName("up", terminalsInDirection("NEW", "up"), "NEW"),
    "Northbound from Newport",
  );
  assert.equal(
    directionFilterName("left", terminalsInDirection("GRV", "left"), "GRV"),
    "Westbound from Grove Street",
  );
  assert.equal(
    directionFilterName("down", terminalsInDirection("HOB", "down"), "HOB"),
    "Southbound from Hoboken",
  );
  assert.equal(
    directionFilterName("right", terminalsInDirection("GRV", "right"), "GRV"),
    "New York-bound only",
  );
});

test("Newport direction filters match directed services across stations", () => {
  const north = servicesInDirection("NEW", "up");
  const east = servicesInDirection("NEW", "right");
  assert.deepEqual(
    north.map((service) => [service.line, service.target]),
    [
      ["HOB-WTC", "HOB"],
      ["JSQ-33S VIA HOB", "33S"],
    ],
  );
  assert(matchesDirectedServices(north, "HOB", "HOB-WTC"));
  assert(matchesDirectedServices(north, "33S", "JSQ-33S VIA HOB"));
  assert(!matchesDirectedServices(north, "33S", "JSQ-33S"));
  assert(!matchesDirectedServices(north, "33S", "HOB-33S"));
  assert(!matchesDirectedServices(north, "WTC", "HOB-WTC"));
  assert(matchesDirectedServices(east, "33S", "JSQ-33S"));
  assert(!matchesDirectedServices(east, "33S", "JSQ-33S VIA HOB"));
  assert(matchesDirectedServices(north, "33S")); // Unknown line remains visible.
  assert(matchesDirectedServices(north, "HOB"));
});

test("filter toggle compares the actual possible matches over selected stations", () => {
  const hobokenEast = servicesInDirection("HOB", "right");
  assert(!directionFilterDiffers(hobokenEast, "33S", ["HOB"]));
  assert(directionFilterDiffers(hobokenEast, "33S", ["NEW", "HOB"]));
  assert(
    directionFilterDiffers(servicesInDirection("NEW", "right"), "33S", ["NEW"]),
  );
  assert(
    directionFilterDiffers(servicesInDirection("NEW", "up"), "HOB", [
      "NEW",
      "HOB",
    ]),
  );
  assert(
    !directionFilterDiffers(servicesInDirection("EXP", "right"), "WTC", [
      "EXP",
      "NEW",
      "HOB",
    ]),
  );
  assert(!directionFilterDiffers([], "WTC", ["EXP"]));
});

test("direction selections extend to other stations on the same services", () => {
  const north = servicesInDirection("NEW", "up");
  const knownMatch = (station) =>
    servicesAtStation(station).some((service) =>
      matchesDirectedServices(north, service.target, service.line),
    );
  assert(knownMatch("HOB"));
  assert(knownMatch("CHR"));
  assert(knownMatch("WTC"));
  assert(!knownMatch("33S"));
  assert(!knownMatch("NWK"));
  assert(matchesDirectedServices(north, "WTC", "unrecognized"));
  assert(matchesDirectedServices(north, undefined, undefined));
});

test("line colors identify only explicitly defined services", () => {
  assert.equal(lineCodeForColor("#65c100"), "HOB-WTC");
  assert.equal(lineCodeForColor("#ff9900"), "JSQ-33S");
  assert.equal(lineCodeForColor("#d93a30"), "NWK-WTC");
  assert.equal(lineCodeForColor("#4d92fb"), "HOB-33S");
  assert.equal(lineCodeForColor("#4d92fb,#ff9900"), "JSQ-33S VIA HOB");
  assert.equal(lineCodeForColor("#ff9900,#4d92fb"), "JSQ-33S VIA HOB");
  assert.equal(lineCodeForColor("#63aa13"), undefined);
  assert.equal(lineCodeForColor("#abcdef"), undefined);
  assert.equal(lineCodeForColor(null), undefined);
});

test("every physical edge has headings in both directions", () => {
  for (const { stops } of lines)
    for (let i = 1; i < stops.length; i++) {
      assert(departureDirection(stops[i - 1], stops[i], stops));
      assert(departureDirection(stops[i], stops[i - 1], stops));
    }
  assert.equal(departureDirection("GRV", "NEW", ["GRV", "NEW"]), "right");
  assert.equal(departureDirection("NEW", "GRV", ["GRV", "NEW"]), "down");
});
