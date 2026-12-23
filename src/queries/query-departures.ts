import { z } from "zod";
import type {
  Departure,
  DepartureFeed,
  DepartureStations,
} from "../transit/departures.ts";
import { fetchViaProxy } from "../proxy/client.ts";
import { compareDepartures } from "../transit/departures.ts";
import { lineCodeForColor, stationNames } from "../transit/stations.ts";
import { feeds } from "./feeds.ts";

const optionalString = z.string().optional().catch(undefined);
const rawDeparture = z
  .object({
    headSign: optionalString,
    lastUpdated: optionalString,
    lineColor: optionalString,
    secondsToArrival: z
      .union([z.string(), z.number()])
      .optional()
      .catch(undefined),
    target: optionalString,
  })
  .catch({});
const rawDirection = z
  .object({ messages: z.array(rawDeparture).catch([]) })
  .catch({ messages: [] });
const rawStation = z
  .object({
    consideredStation: optionalString,
    destinations: z.array(rawDirection).catch([]),
  })
  .catch({ destinations: [] });
const rawFeed = z.object({ results: z.array(rawStation) });

function parseTrain(message: z.infer<typeof rawDeparture>): Departure {
  const { headSign, secondsToArrival, lastUpdated, lineColor, target } =
    message;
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
  feed: unknown,
  checkedAt: number,
): DepartureFeed {
  const parsed = rawFeed.safeParse(feed);
  if (!parsed.success)
    throw new Error("Invalid PATH response", { cause: parsed.error });
  const stations: DepartureStations = Object.create(null);
  for (const station of parsed.data.results) {
    const code = station.consideredStation;
    if (typeof code !== "string" || !Object.hasOwn(stationNames, code))
      continue;
    const { departures } = (stations[code] ??= { departures: [] });
    for (const direction of station.destinations) {
      for (const message of direction.messages)
        departures.push(parseTrain(message));
    }
  }
  for (const station of Object.values(stations))
    station?.departures.sort(compareDepartures);
  return { checkedAt, stations };
}

export async function queryDepartures(
  requestSignal: AbortSignal,
  previousOffset: number,
) {
  const response = await fetchViaProxy(feeds.departures, {
    headers: { Accept: "application/json" },
    signal: requestSignal,
  });
  if (!response.ok) throw Error("Feed unavailable");
  const serverTime = Date.parse(response.headers.get("Date") ?? "");
  const receivedAt = Date.now();
  const feed = await response.json();
  requestSignal.throwIfAborted();
  const offset = Number.isFinite(serverTime)
    ? serverTime - receivedAt
    : previousOffset;
  return { data: parseDepartures(feed, Date.now() + offset), offset };
}
