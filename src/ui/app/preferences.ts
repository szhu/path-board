import type { Filter } from "../boards/filter.ts";
import { required } from "../../extends/typescript.ts";
import {
  departureDirection,
  stationNames,
  validStationPath,
} from "../../transit/stations.ts";
import { normalizeFilter } from "../boards/filter.ts";

const storage = window.pathStorage;

export function persistFilter(filter: Filter) {
  const {
    terminal: destinationFilter,
    heading: filterHeading,
    anchor: filterStation,
    mode: filterMode,
  } = filter;
  const url = new URL(window.location.href);
  if (destinationFilter) url.searchParams.set("destination", destinationFilter);
  else url.searchParams.delete("destination");
  if (filterHeading) url.searchParams.set("heading", filterHeading);
  else url.searchParams.delete("heading");
  if (filterStation) url.searchParams.set("from", filterStation);
  else url.searchParams.delete("from");
  if (destinationFilter && filterMode === "direction")
    url.searchParams.set("filter", "direction");
  else url.searchParams.delete("filter");
  window.history.replaceState(null, "", url);
  try {
    // Preserve: What I want to persist when the filter is cleared is whether we
    // filter by direction or by terminal stop, not which direction or which
    // terminal stop.
    storage.setItem("path-filter-mode", filterMode);
    if (destinationFilter)
      storage.setItem("path-destination-filter", destinationFilter);
    else storage.removeItem("path-destination-filter");
    if (filterStation) storage.setItem("path-filter-station", filterStation);
    else storage.removeItem("path-filter-station");
    if (filterHeading) storage.setItem("path-filter-heading", filterHeading);
    else storage.removeItem("path-filter-heading");
  } catch {
    // The URL still records the filter.
  }
}

export function persistSelection(codes: string[], clearFilter: boolean) {
  const url = new URL(window.location.href);
  url.searchParams.set("station", required(codes[0]));
  if (codes.length > 1) url.searchParams.set("path", codes.join(","));
  else url.searchParams.delete("path");
  if (clearFilter)
    for (const key of ["destination", "heading", "filter", "from"])
      url.searchParams.delete(key);
  window.history.replaceState(null, "", url);
  try {
    storage.setItem("path-station-view", required(codes[0]));
    storage.setItem("path-station-path", codes.join(","));
    if (clearFilter) {
      storage.removeItem("path-destination-filter");
      storage.removeItem("path-filter-heading");
      storage.removeItem("path-filter-station");
    }
  } catch {
    /* Best-effort operation. */
  }
}

export function readPreferences() {
  const params = new URLSearchParams(window.location.search);
  const linked = params.get("station");
  let filterMode: Filter["mode"] = "terminal";
  let savedStation;
  let savedDestination;
  let savedHeading;
  let savedPath;
  let savedAnchor;
  try {
    savedStation = storage.getItem("path-station-view");
    savedDestination = storage.getItem("path-destination-filter");
    savedHeading = storage.getItem("path-filter-heading");
    savedAnchor = storage.getItem("path-filter-station");
    savedPath = storage.getItem("path-station-path");
    if (storage.getItem("path-filter-mode") === "direction")
      filterMode = "direction";
  } catch {
    // Start from the URL when storage is unavailable.
  }
  const linkedStation = linked !== null && Object.hasOwn(stationNames, linked);
  const linkedFilter = params.has("destination");
  const station = linkedStation ? linked : savedStation;
  const target =
    linkedStation || linkedFilter
      ? params.get("destination")
      : savedDestination;
  const heading =
    linkedStation || linkedFilter ? params.get("heading") : savedHeading;
  if (linkedFilter)
    filterMode =
      params.get("filter") === "direction" ? "direction" : "terminal";
  const anchor =
    (linkedStation || linkedFilter ? params.get("from") : savedAnchor) ||
    station;
  let selection: string[] = [];
  if (station && Object.hasOwn(stationNames, station)) {
    const path = (linkedStation ? params.get("path") : savedPath)?.split(",");
    selection =
      validStationPath(path) && path[0] === station ? path : [station];
  }
  return {
    filter: normalizeFilter(
      target,
      heading || departureDirection(anchor ?? "", target ?? null),
      anchor,
      filterMode,
    ),
    selection,
  };
}
