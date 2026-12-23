import type {
  Departure,
  DepartureFeed,
  DepartureStations,
} from "./departure-types.ts";

interface RawDeparture {
  headSign?: unknown;
  lastUpdated?: unknown;
  lineColor?: unknown;
  secondsToArrival?: unknown;
  target?: unknown;
}
interface RawDirection {
  messages?: (RawDeparture | null)[];
}
interface RawStation {
  consideredStation?: unknown;
  destinations?: (RawDirection | null)[];
}
interface RawFeed {
  results?: (RawStation | null)[];
}
import { lineCodeForColor, stationNames } from "./stations.ts";
import { compareDepartures } from "./train-rows.ts";

function parseTrain(message: RawDeparture | null | undefined): Departure {
  const { headSign, secondsToArrival, lastUpdated, lineColor, target } =
    message ?? {};
  const updated =
    typeof lastUpdated === "string" ? Date.parse(lastUpdated) : NaN;
  const seconds =
    typeof secondsToArrival === "number" ||
    (typeof secondsToArrival === "string" && secondsToArrival.trim())
      ? Number(secondsToArrival)
      : NaN;
  const name = typeof headSign === "string" ? headSign.trim() : "";
  const color =
    typeof lineColor === "string" &&
    /^[0-9a-f]{6}(?:\s*,\s*[0-9a-f]{6})*$/i.test(lineColor)
      ? lineColor
          .toLowerCase()
          .split(",")
          .map((part) => "#" + part.trim())
          .join(",")
      : null;
  const hasEta = seconds >= 0 && Number.isFinite(updated + seconds * 1000);
  return {
    arrivesAt: hasEta ? updated + seconds * 1000 : null,
    color,
    line: lineCodeForColor(color),
    name,
    target: typeof target === "string" ? target : null,
    updatedAt: Number.isFinite(updated) ? updated : null,
  };
}

// Preserve: Always show all matching entries, and if anything is unusable show
// a - or ? and sort it last. If it's unusable to the point of not even knowing
// what station it goes under, then omit it. No freshness cutoff at ingestion.
export function parseDepartures(
  feed: RawFeed | null | undefined,
  checkedAt: number,
): DepartureFeed {
  if (!Array.isArray(feed?.results)) throw new Error("Invalid PATH response");
  const stations: DepartureStations = Object.create(null);
  for (const station of feed.results) {
    if (!station) continue;
    const code = station.consideredStation;
    if (typeof code !== "string" || !Object.hasOwn(stationNames, code))
      continue;
    const { departures } = (stations[code] ??= { departures: [] });
    if (!Array.isArray(station.destinations)) continue;
    for (const direction of station.destinations) {
      if (!Array.isArray(direction?.messages)) continue;
      for (const message of direction.messages)
        departures.push(parseTrain(message));
    }
  }
  for (const station of Object.values(stations))
    station?.departures.sort(compareDepartures);
  return { checkedAt, stations };
}
