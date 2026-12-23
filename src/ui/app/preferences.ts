import type { Filter } from "../boards/filter.ts";
import {
  departureDirection,
  stationNames,
  validStationPath,
} from "../../transit/stations.ts";
import { directionFilter, stationFilter } from "../boards/filter.ts";

const storage = window.pathStorage;

export function persistRoute(selection: string[], filter: Filter) {
  const url = new URL(window.location.href);
  url.searchParams.set("station", selection[0] ?? "");
  for (const key of [
    "path",
    "destination",
    "heading",
    "filter",
    "from",
    "toPath",
  ])
    url.searchParams.delete(key);
  if (selection.length > 1) url.searchParams.set("path", selection.join(","));

  if (filter.kind === "stations")
    url.searchParams.set("toPath", filter.stops.join(","));
  if (filter.kind === "direction") {
    url.searchParams.set("filter", "direction");
    url.searchParams.set("heading", filter.heading);
    url.searchParams.set("from", filter.anchor);
  }
  window.history.replaceState(null, "", url);

  try {
    storage.setItem("path-station-view", selection[0] ?? "");
    storage.setItem("path-station-path", selection.join(","));
    storage.removeItem("path-destination-filter");
    storage.removeItem("path-filter-mode");
    storage.removeItem("path-filter-heading");
    storage.removeItem("path-filter-station");
    storage.removeItem("path-to-path");
    if (filter.kind === "stations")
      storage.setItem("path-to-path", filter.stops.join(","));
    if (filter.kind === "direction") {
      storage.setItem("path-filter-heading", filter.heading);
      storage.setItem("path-filter-station", filter.anchor);
    }
  } catch {
    // The URL still records the route.
  }
}

export function readPreferences() {
  const params = new URLSearchParams(window.location.search);
  const linked = params.get("station");
  const linkedStation =
    linked !== null && (linked === "" || Object.hasOwn(stationNames, linked));
  const linkedFilter =
    params.has("toPath") ||
    params.has("destination") ||
    params.get("filter") === "direction";
  function saved(key: string) {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  }
  const station = linkedStation ? linked : saved("path-station-view");
  const path = (
    linkedStation ? params.get("path") : saved("path-station-path")
  )?.split(",");
  const selection =
    station && Object.hasOwn(stationNames, station)
      ? validStationPath(path) && path[0] === station
        ? path
        : [station]
      : [];
  const fromLink = linkedStation || linkedFilter;
  const toPath = (
    fromLink ? params.get("toPath") : saved("path-to-path")
  )?.split(",");
  // Read old shared links and saved preferences as well as the new route
  // format.
  const target = fromLink
    ? params.get("destination")
    : saved("path-destination-filter");
  const anchor =
    (fromLink ? params.get("from") : saved("path-filter-station")) ||
    station ||
    "";
  const heading = fromLink
    ? params.get("heading")
    : saved("path-filter-heading");
  const byDirection = fromLink
    ? params.get("filter") === "direction"
    : !!heading &&
      !!anchor &&
      (!target || saved("path-filter-mode") === "direction");
  const filter = validStationPath(toPath)
    ? stationFilter(toPath)
    : byDirection
      ? directionFilter(
          anchor,
          heading || departureDirection(anchor, target) || "",
        )
      : stationFilter(
          target && Object.hasOwn(stationNames, target) ? [target] : [],
        );
  return { filter, selection };
}
