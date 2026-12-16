import {
  alertMessageParts,
  alertMessageText,
  alertTargets,
  alertTitle,
  groupAlerts,
  lineAlertLevel,
} from "./alerts.js";
import { constants } from "./constants.js";
import { countdown, predictionExpiry } from "./countdown.js";
import { feeds } from "./data/feeds.js";
import { timeZone } from "./data/path.js";
import {
  beginFeedRequest,
  departureRefreshDelay,
  waitForInitialData,
} from "./feeds.js";
import { bindPageScroll } from "./page-scroll.js";
import { fetchViaProxy } from "./proxy.js";
import { bindRefreshPress } from "./refresh-press.js";
import {
  corroboratedLines,
  prepareTimetable,
  supplementDepartures,
  unzipTimetable,
  upcomingScheduled,
} from "./schedule.js";
import { setupStationMap } from "./station-map.js";
import {
  departureDirection,
  directionFilterDiffers,
  directionFilterName,
  directionNames,
  lineCodeForColor,
  lines,
  matchesDirectedServices,
  servicesInDirection,
  setRangeLabel,
  stationNames,
  validStationPath,
} from "./stations.js";
import {
  compareDepartures,
  matchTrainRows,
  predictionDisclaimer,
  rowOrderChanged,
} from "./train-rows.js";

document.documentElement.style.setProperty(
  "--board-animation-duration",
  constants.boardAnimationMs + "ms",
);

document.documentElement.style.setProperty(
  "--page-fade-duration",
  constants.pageFadeMs + "ms",
);

document.documentElement.style.setProperty(
  "--interaction-feedback-duration",
  constants.interactionFeedbackMs + "ms",
);

const storage = window.pathStorage;
const mapTrigger = document.querySelector("#primary");
const mapDialog = document.querySelector("#station-map");
const primaryName = document.querySelector("#primary-name");
const template = document.querySelector("#station-board");
const filterBar = document.querySelector("#destination-filter");
const filterSlot = filterBar.parentElement;
const filterLabel = document.querySelector("#destination-filter-label");
const switchDestinationMode = document.querySelector(
  "#switch-destination-mode",
);
const clearDestination = document.querySelector("#clear-destination");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const directionIcon = document.querySelector("#route-direction-icon");
const cautionIcon = document.querySelector("#route-caution-icon");
const infoIcon = document.querySelector("#route-info-icon");
function alertIcon(level) {
  return (level === "warn" ? cautionIcon : infoIcon).content.cloneNode(true);
}
const refresh = document.querySelector(".refresh");
const clock = document.querySelector("#clock");
const predictionNote = document.querySelector("#prediction-note");
const status = document.querySelector("#feed-status");
const boardContainer = document.querySelector(".station-boards");
const boards = new Map();
const timeOptions = {
  hour: "numeric",
  minute: "2-digit",
  timeZone,
};
const timeFormat = new Intl.DateTimeFormat("en-US", timeOptions);
const clockFormat = new Intl.DateTimeFormat("en-US", {
  ...timeOptions,
  second: "2-digit",
});
let data;
let timetable;
let scheduleCheckedAt = 0;
let alertLines = new Map();
let alertStations = new Map();
let failed = false;
let reloading = false;
let timeOffset = 0;
let selection = [];
let destinationFilter = "";
let filterHeading = "";
let filterStation = "";
let filterServices = [];
let filterMode = "terminal";

function hasDirectionAlternative() {
  return directionFilterDiffers(filterServices, destinationFilter, selection);
}

function filtersByDirection() {
  return filterMode === "direction" && filterServices.length > 0;
}

// Preserve: Tap a terminal stop to filter for it across all shown boards.
function matchesFilter(
  train,
  terminal = destinationFilter,
  services = filtersByDirection() ? filterServices : null,
) {
  return services
    ? matchesDirectedServices(services, train.target, train.line)
    : train.target === terminal;
}

let boardTransition;

function animateBoardChange(update) {
  if (
    document.startViewTransition &&
    !reducedMotion.matches &&
    getComputedStyle(mapDialog).display === "none"
  ) {
    const transition = document.startViewTransition(update);
    boardTransition = transition;
    const clear = () => {
      if (boardTransition === transition) boardTransition = undefined;
    };
    transition.finished.then(clear, clear);
  } else update();
}

function setDestinationFilter(code, direction = "", anchor = "", save = false) {
  destinationFilter = Object.hasOwn(stationNames, code) ? code : "";
  filterHeading =
    destinationFilter && Object.hasOwn(directionNames, direction)
      ? direction
      : "";
  filterStation =
    destinationFilter && Object.hasOwn(stationNames, anchor) ? anchor : "";
  // Preserve: The filter is basically for line + direction. One is no longer
  // always a subset of the other.
  filterServices = servicesInDirection(filterStation, filterHeading);
  const byDirection = filtersByDirection();
  filterBar.hidden = !destinationFilter;
  filterLabel.textContent = destinationFilter
    ? byDirection
      ? directionFilterName(
          filterHeading,
          new Set(filterServices.map((service) => service.target)),
          selection.length > 1 ? filterStation : "",
        )
      : stationNames[destinationFilter] + " only"
    : "";
  switchDestinationMode.hidden = !hasDirectionAlternative();
  switchDestinationMode.setAttribute(
    "aria-label",
    byDirection ? "Filter by terminal" : "Filter by direction",
  );
  if (save) {
    const url = new URL(window.location.href);
    if (destinationFilter)
      url.searchParams.set("destination", destinationFilter);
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
      // Preserve: What I want to persist when the filter is cleared is whether
      // we filter by direction or by terminal stop, not which direction or
      // which terminal stop.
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
}

// Preserve: Instead of flashing the entire set of charts when toggling the
// filter, just animate the lines. Animate the boards moving down to accommodate
// the filter UI.
function applyDestinationFilter(code, direction, anchor, mode = filterMode) {
  const previousTerminal = destinationFilter;
  const previousServices = filtersByDirection() ? filterServices : null;
  const oldHeight = filterSlot.getBoundingClientRect().height;
  for (const animation of filterSlot.getAnimations()) animation.cancel();
  filterMode = mode;
  setDestinationFilter(code, direction, anchor, true);
  render(
    (train) =>
      !previousTerminal ||
      matchesFilter(train, previousTerminal, previousServices),
  );
  const height = filterSlot.getBoundingClientRect().height;
  if (!reducedMotion.matches && !boardTransition && oldHeight !== height) {
    filterSlot.animate(
      [
        { height: oldHeight + "px", overflow: "clip" },
        { height: height + "px", overflow: "clip" },
      ],
      rowMotion,
    );
  }
}

function changeDestination(code, direction, anchor, fromKeyboard) {
  const previous = destinationFilter;
  applyDestinationFilter(code, direction, anchor);
  if (fromKeyboard) {
    const focus = destinationFilter
      ? clearDestination
      : (document.querySelector(
          '.destination[data-target="' + CSS.escape(previous) + '"]',
        ) ?? mapTrigger);
    focus.focus({ preventScroll: true });
  }
}

clearDestination.addEventListener("click", (event) =>
  changeDestination("", "", "", !event.detail),
);
switchDestinationMode.addEventListener("click", () => {
  const mode = filtersByDirection() ? "terminal" : "direction";
  applyDestinationFilter(destinationFilter, filterHeading, filterStation, mode);
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setupBoard(code) {
  const mount = element("div", "station-board");
  mount.style.viewTransitionName = "station-" + code;
  mount.append(template.content.cloneNode(true));
  const title = mount.querySelector("h2");
  title.id = "board-" + code + "-title";
  mount.querySelector("section").setAttribute("aria-labelledby", title.id);
  const stationBadge = mount.querySelector(".station-alert");
  stationBadge.setAttribute(
    "aria-label",
    "Show service alerts for " + stationNames[code],
  );
  stationBadge.addEventListener("click", revealAlerts);
  return {
    empty: mount.querySelector(".empty"),
    list: mount.querySelector(".departures"),
    mount,
    stationBadge,
    title,
    unit: title.closest(".unit"),
  };
}

const stationMap = setupStationMap({
  onDrop(range) {
    animateBoardChange(() => setSelection(range, true));
  },
  onNeighbor(code) {
    const first = selection[0];
    animateBoardChange(() =>
      setSelection(
        selection.length === 2 && selection[1] === code
          ? [first]
          : [first, code],
        true,
      ),
    );
  },
  onStation(code) {
    animateBoardChange(() => setSelection([code], true));
  },
});
mapTrigger.addEventListener("click", openStationMap);
document.addEventListener(
  "pointerdown",
  (event) => {
    document.documentElement.toggleAttribute(
      "data-touch",
      event.pointerType === "touch",
    );
  },
  { capture: true },
);
document.addEventListener(
  "keydown",
  () => {
    document.documentElement.removeAttribute("data-touch");
  },
  { capture: true },
);

function setSelection(codes, save = false) {
  if (!validStationPath(codes)) return;
  const sameStations =
    selection.length === codes.length &&
    selection.every((code) => codes.includes(code));
  // Preserve: The terminal stop filter should clear when selecting a new set of
  // stations!
  const clearFilter = save && !sameStations;
  if (clearFilter) setDestinationFilter("");
  selection = codes;
  for (const [code, board] of boards) {
    if (!selection.includes(code)) {
      board.mount.remove();
      boards.delete(code);
    }
  }
  for (const code of selection) {
    if (!boards.has(code)) boards.set(code, setupBoard(code));
    boardContainer.append(boards.get(code).mount);
  }
  setRangeLabel(primaryName, selection);
  stationMap.update(selection);
  if (save) {
    const url = new URL(window.location.href);
    url.searchParams.set("station", selection[0]);
    if (selection.length > 1) url.searchParams.set("path", selection.join(","));
    else url.searchParams.delete("path");
    if (clearFilter)
      for (const key of ["destination", "heading", "filter", "from"])
        url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
    try {
      storage.setItem("path-station-view", selection[0]);
      storage.setItem("path-station-path", selection.join(","));
      if (clearFilter) {
        storage.removeItem("path-destination-filter");
        storage.removeItem("path-filter-heading");
        storage.removeItem("path-filter-station");
      }
    } catch {
      /* Best-effort operation. */
    }
  }
  render();
}

function restoreSelection() {
  const params = new URLSearchParams(window.location.search);
  const linked = params.get("station");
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
  const linkedStation = Object.hasOwn(stationNames, linked);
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
  if (Object.hasOwn(stationNames, station)) {
    const path = (linkedStation ? params.get("path") : savedPath)?.split(",");
    setSelection(
      validStationPath(path) && path[0] === station ? path : [station],
    );
  }
  setDestinationFilter(
    target,
    heading || departureDirection(anchor, target),
    anchor,
  );
  render();
}

function routeFill(color) {
  const parts = color.split(",");
  return parts.length === 1
    ? color
    : "linear-gradient(90deg, " +
        parts
          .map(
            (part, i) =>
              part +
              " " +
              (100 * i) / parts.length +
              "% " +
              (100 * (i + 1)) / parts.length +
              "%",
          )
          .join(", ") +
        ")";
}

function routeMarkers(color, direction, alert, interactive = true) {
  const route = element("span", "route");
  route.setAttribute("aria-hidden", "true");
  if (direction) {
    route.dataset.direction = direction;
    route.append(directionIcon.content.cloneNode(true));
  }
  if (color) route.style.setProperty("--route", routeFill(color));
  else route.setAttribute("data-unknown", "");
  const markers = element("span", "route-markers");
  markers.append(route);
  if (alert) {
    const badge = element(interactive ? "button" : "span", "route-alert-badge");
    badge.append(alertIcon(alert.level));
    if (interactive) {
      badge.type = "button";
      badge.setAttribute("aria-label", "Show service alerts for " + alert.line);
      badge.setAttribute("aria-controls", "alerts-panel");
      badge.addEventListener("click", revealAlerts);
    } else badge.setAttribute("aria-hidden", "true");
    markers.append(badge);
  }
  return markers;
}

function trainRow({
  train,
  minutes,
  departed,
  unconfirmed,
  alert,
  direction,
  rowKey,
  station,
}) {
  const row = element("li", "train");
  row.dataset.rowKey = rowKey;
  row.toggleAttribute("data-unconfirmed", unconfirmed);
  const filterable = Object.hasOwn(stationNames, train.target);
  const name = element(
    filterable ? "button" : "span",
    "destination",
    train.name || "?",
  );
  if (!train.name) name.title = "Destination unavailable";
  if (filterable) {
    name.type = "button";
    name.dataset.target = train.target;
    name.setAttribute(
      "aria-pressed",
      String(Boolean(destinationFilter) && matchesFilter(train)),
    );
    name.addEventListener("click", (event) =>
      changeDestination(
        destinationFilter && matchesFilter(train) ? "" : train.target,
        direction,
        station,
        !event.detail,
      ),
    );
  }
  const eta = element("span", "eta");
  if (minutes === null) {
    eta.textContent = "?";
    eta.title = "ETA unavailable";
  } else if (departed) {
    eta.textContent = "Departed";
    eta.title = "Based on PATH’s last prediction";
  } else if (minutes) {
    eta.append(
      element("span", "eta-value", String(minutes)),
      element("span", "minutes", "min"),
    );
  } else {
    eta.textContent = "Due";
  }
  // Preserve: Show an icon next to the scheduled ones.
  if (train.scheduled) {
    const icon = document
      .querySelector("#scheduled-icon")
      .content.cloneNode(true);
    eta.prepend(icon);
    const status = unconfirmed
      ? "Scheduled departure, no corroborating live predictions"
      : "Scheduled departure, not a live prediction";
    eta.title = status;
    eta.setAttribute("aria-label", eta.textContent + ", " + status);
  } else if (unconfirmed) {
    eta.setAttribute(
      "aria-label",
      eta.textContent + ", outdated live prediction",
    );
  }
  const markers = routeMarkers(train.color, direction, alert);
  row.append(markers, name, eta);
  return row;
}

// Ignore subpixel changes in row position or board height. Reviewed 2026-12.
const minAnimationMovementPx = 1;
const rowMotion = {
  duration: constants.boardAnimationMs,
  easing: "ease-in-out",
};

function animateTrainRows(board, rows, before, oldHeight, previousFilterKeys) {
  const unit = board.unit.getBoundingClientRect();
  const top = board.list.getBoundingClientRect().top;
  const firstTrailing = previousFilterKeys
    ? rows.findLastIndex((row) => before.has(row.dataset.rowKey)) + 1
    : rows.length;
  const trailing = rows
    .slice(firstTrailing)
    .find((row) => previousFilterKeys.has(row.dataset.rowKey))
    ?.getBoundingClientRect();
  // Preserve: The later ones should slide in from the bottom, clipped by the
  // board.

  // Keep the entering tail together below the old clipping edge.
  const trailingOffset = trailing
    ? Math.max(
        trailing.height,
        unit.top + oldHeight - board.unit.clientTop - trailing.top,
      )
    : 0;
  for (const [index, row] of rows.entries()) {
    if (!row.getClientRects().length) continue;
    const oldTop = before.get(row.dataset.rowKey);
    const slidesFromBottom =
      index >= firstTrailing && previousFilterKeys.has(row.dataset.rowKey);
    if (oldTop === undefined && !slidesFromBottom) {
      row.animate(
        previousFilterKeys && index < firstTrailing
          ? [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0)" }]
          : [{ opacity: 0 }, { opacity: getComputedStyle(row).opacity }],
        rowMotion,
      );
      continue;
    }

    const offset =
      oldTop === undefined
        ? trailingOffset
        : oldTop - (row.getBoundingClientRect().top - top);
    if (Math.abs(offset) >= minAnimationMovementPx)
      row.animate(
        [{ transform: "translateY(" + offset + "px)" }, { transform: "none" }],
        rowMotion,
      );
  }
  const height = board.unit.getBoundingClientRect().height;
  if (Math.abs(oldHeight - height) >= minAnimationMovementPx) {
    board.unit.animate(
      [{ height: oldHeight + "px" }, { height: height + "px" }],
      rowMotion,
    );
  }
}

function renderBoard(board, code, now, healthyLines, matchesPreviousFilter) {
  let nextChangeAt = Infinity;
  const level = alertStations.get(code) ?? "";
  board.stationBadge.hidden = !level;
  if (board.stationBadge.dataset.level !== level) {
    board.stationBadge.dataset.level = level;
    board.stationBadge.replaceChildren(...(level ? [alertIcon(level)] : []));
  }
  const station = data?.stations[code];
  const live = (station?.departures ?? []).filter(
    (train) => !destinationFilter || matchesFilter(train),
  );
  // Include recently elapsed timetable entries for matching, not display. A
  // live prediction just before now can still match one of these trips.
  const scheduled = upcomingScheduled(
    timetable,
    code,
    now,
    now - 2 * constants.scheduleMatchMs,
  ).filter((train) => !destinationFilter || matchesFilter(train));
  const merged = supplementDepartures(live, scheduled, now);
  const previous = board.departures ?? [];
  const mergedSignature = JSON.stringify(merged);
  if (board.mergedSignature !== mergedSignature) {
    board.departures = matchTrainRows(previous, merged);
    board.mergedSignature = mergedSignature;
  }
  const trains = board.departures.map((train) => {
    const line = train.line;
    const alertLevel = lineAlertLevel(line, alertLines);
    const { minutes, departed, nextChange } = countdown(train, now);
    nextChangeAt = Math.min(nextChangeAt, nextChange);
    return {
      alert: alertLevel ? { level: alertLevel, line } : undefined,
      // Preserve: Keep rows getting aged out but show that they are getting
      // aged out by saying Left or Departed.
      departed,
      direction: departureDirection(
        code,
        train.target,
        lines.find((item) => item.code === line)?.stops,
      ),
      minutes,
      rowKey: String(train.rowKey),
      station: code,
      train,
      unconfirmed: train.scheduled
        ? !healthyLines.has(line)
        : now >= predictionExpiry(train),
    };
  });
  let notice = "";
  if (!trains.length && !data && !failed) notice = "Connecting to PATH…";
  else if (!trains.length && (!station || failed))
    notice = "Live predictions unavailable.";
  else if (!trains.length)
    notice = destinationFilter ? "No matching trains." : "No upcoming trains.";
  const signature = JSON.stringify([
    code,
    destinationFilter,
    filterMode,
    filterHeading,
    trains,
    notice,
  ]);
  if (board.signature !== signature) {
    const animate =
      board.station === code &&
      document.documentElement.classList.contains("ready") &&
      !document.hidden &&
      !reducedMotion.matches &&
      !boardTransition &&
      rowOrderChanged(previous, board.departures);
    const oldHeight = animate ? board.unit.getBoundingClientRect().height : 0;
    const before = new Map();
    if (animate) {
      const top = board.list.getBoundingClientRect().top;
      for (const row of board.list.children) {
        if (row.getClientRects().length)
          before.set(row.dataset.rowKey, row.getBoundingClientRect().top - top);
      }
      for (const animation of board.unit.getAnimations()) animation.cancel();
    }
    board.signature = signature;
    board.station = code;
    board.title.textContent = stationNames[code];
    board.list.setAttribute("aria-label", stationNames[code] + " departures");
    const focused = document.activeElement?.closest(".train");
    const focusedName =
      focused && board.list.contains(focused) ? focused.dataset.rowKey : "";
    const rows = trains.map(trainRow);
    board.list.replaceChildren(...rows);
    rows
      .find((row) => row.dataset.rowKey === focusedName)
      ?.querySelector(".destination[data-target]")
      ?.focus({ preventScroll: true });
    board.list.hidden = !trains.length;
    board.empty.hidden = !notice;
    board.empty.textContent = notice;
    if (animate) {
      // Preserve: Only render outside of the window the ones that pass the
      // current filter criteria. Otherwise when clearing a filter some rows
      // slide from the bottom when they should just appear.
      const previousFilterKeys = matchesPreviousFilter
        ? new Set(
            trains
              .filter((row) => matchesPreviousFilter(row.train))
              .map((row) => row.rowKey),
          )
        : null;
      animateTrainRows(board, rows, before, oldHeight, previousFilterKeys);
    }
  }
  return { nextChangeAt, rows: trains };
}

let countdownTimer;
let departuresTimer;

function stopUpdateTimers() {
  clearTimeout(countdownTimer);
  clearTimeout(departuresTimer);
}

function scheduleDepartureRefresh() {
  clearTimeout(departuresTimer);
  if (!document.hidden && !reloading)
    departuresTimer = setTimeout(
      loadDepartures,
      departureRefreshDelay(Date.now() + timeOffset),
    );
}

function render(matchesPreviousFilter) {
  if (reloading) return;
  const now = Date.now() + timeOffset;
  const healthyLines = corroboratedLines(data?.stations, timetable, now);
  const displayed = selection.map((code) =>
    renderBoard(
      boards.get(code),
      code,
      now,
      healthyLines,
      matchesPreviousFilter,
    ),
  );
  const note = predictionDisclaimer(displayed.flatMap((board) => board.rows));
  if (predictionNote.textContent !== note) predictionNote.textContent = note;
  predictionNote.hidden = !note;
  const nextChange = Math.min(
    ...healthyLines.values(),
    ...displayed.map((board) => board.nextChangeAt),
  );
  clearTimeout(countdownTimer);
  if (!document.hidden && Number.isFinite(nextChange))
    countdownTimer = setTimeout(
      render,
      Math.max(0, nextChange - (Date.now() + timeOffset)),
    );
  // Preserve: Omit the time when we couldn’t refresh so that the layout
  // definitely accommodates it.
  clock.hidden = failed || !data;
  const label = failed ? "Couldn’t refresh" : data ? "Live" : "Connecting";
  if (status.textContent !== label) status.textContent = label;
  refresh.dataset.state = label === "Live" ? "live" : "other";
}

function parseTrain(message) {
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
function parseDepartures(feed, checkedAt) {
  if (!Array.isArray(feed?.results)) throw new Error("Invalid PATH response");
  const stations = Object.create(null);
  for (const station of feed.results) {
    const code = station?.consideredStation;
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
  for (const { departures } of Object.values(stations))
    departures.sort(compareDepartures);
  return { checkedAt, stations };
}

async function loadSchedule(kind = "auto") {
  if (
    document.hidden ||
    reloading ||
    Date.now() - scheduleCheckedAt < constants.scheduleRefreshMs
  )
    return;
  const request = beginFeedRequest(feeds.schedule, kind);
  const { signal } = request;
  try {
    const response = await fetchViaProxy(feeds.schedule, {
      headers: { Accept: "application/zip" },
      signal,
    });
    if (!response.ok) throw Error("Timetable unavailable");
    const tables = await unzipTimetable(await response.arrayBuffer());
    signal.throwIfAborted();
    const next = prepareTimetable(tables);
    if (!request.finish(true)) return;
    timetable = next;
    scheduleCheckedAt = Date.now();
    render();
  } catch (error) {
    if (request.finish(false))
      console.warn("Could not load PATH timetable:", error.message);
  }
}

async function loadDepartures(kind = "auto") {
  if (reloading || document.hidden) return;
  const request = beginFeedRequest(feeds.departures, kind);
  const { signal } = request;
  scheduleDepartureRefresh();
  refresh.setAttribute("aria-busy", "true");
  let success = false;
  try {
    const response = await fetchViaProxy(feeds.departures, {
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) throw new Error("Feed unavailable");
    const serverTime = Date.parse(response.headers.get("Date"));
    const receivedAt = Date.now();
    const feed = await response.json();
    signal.throwIfAborted();
    const offset = Number.isFinite(serverTime)
      ? serverTime - receivedAt
      : timeOffset;
    const next = parseDepartures(feed, Date.now() + offset);
    timeOffset = offset;
    data = next;
    // Preserve: Display the time departures were last retrieved, rather than
    // the current time.
    clock.textContent = clockFormat.format(data.checkedAt) + " ET";
    clock.dateTime = new Date(data.checkedAt).toISOString();
    success = true;
  } catch {
    // Publish a failure only if neither request succeeded or is still pending.
  } finally {
    if (request.finish(success)) {
      failed = !success;
      scheduleDepartureRefresh();
      if (!reloading) refresh.removeAttribute("aria-busy");
      render();
    }
  }
}

const alertsToggle = document.querySelector("#alerts-toggle");
const alertsLabel = document.querySelector("#alerts-label");
const alertsCaution = document.querySelector("#alerts-caution");

const alertsPanel = document.querySelector("#alerts-panel");
const alertsInfo = document.querySelector("#alerts-info");
const alertsList = document.querySelector("#alerts-list");
let alertSignature;
let alertsCheckedAt;

function setAlertsOpen(open) {
  alertsPanel.inert = !open;
  alertsToggle.setAttribute("aria-expanded", String(open));
  if (
    open &&
    (!alertsCheckedAt ||
      Date.now() - alertsCheckedAt >= constants.alertsRefreshMs)
  )
    loadAlerts("manual");
}

alertsToggle.addEventListener("click", () => setAlertsOpen(alertsPanel.inert));

// Preserve: For lines mentioned in service alerts, show a small uncolored
// caution badge next to the circle. When you click it, open service alerts,
// smooth scrolling to show all of them.
async function revealAlerts() {
  setAlertsOpen(true);
  await new Promise(requestAnimationFrame);
  await Promise.allSettled(
    alertsPanel.getAnimations().map((animation) => animation.finished),
  );
  if (alertsPanel.inert) return;
  alertsToggle.focus({ preventScroll: true });
  const bounds = alertsPanel.getBoundingClientRect();
  alertsPanel.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
    block: bounds.height > window.innerHeight ? "start" : "nearest",
  });
}

const expandedAlerts = new Set();
function alertMarker(line, level) {
  return routeMarkers(line.color, "", { level, line: line.code }, false);
}

function alertUpdate({ message, timestamp }) {
  const content = element("div", "alert-update");
  const time = timestamp ? timeFormat.format(timestamp) : null;
  content.append(
    time
      ? element("time", "alert-time", time + " ET")
      : element("span", "alert-time", "?"),
  );
  for (const { text, href } of alertMessageParts(
    alertMessageText(message, time),
  )) {
    if (!href) content.append(document.createTextNode(text));
    else {
      const link = element("a", "", text);
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      content.append(link);
    }
  }
  return content;
}

function alertEvent(event) {
  const item = document.createElement("li");
  item.dataset.level = event.level;
  const markers = element("span", "alert-markers");
  markers.setAttribute("role", "img");
  markers.setAttribute(
    "aria-label",
    (event.level === "warn" ? "Warning" : "Informational alert") +
      (event.relatedLines.length ? ", " + event.relatedLines.join(", ") : ""),
  );
  for (const code of event.relatedLines) {
    const line = lines.find((line) => line.code === code);
    if (line) markers.append(alertMarker(line, event.level));
  }
  if (!markers.childElementCount) markers.append(alertIcon(event.level));
  const content = element("div", "alert-body");
  content.append(alertUpdate(event.updates[0]));
  if (event.updates.length > 1) {
    const earlierCount = event.updates.length - 1;
    const toggle = element(
      "button",
      "alert-history-toggle",
      earlierCount + " earlier update" + (earlierCount === 1 ? "" : "s"),
    );
    toggle.type = "button";
    const history = element("div", "alert-history");
    const clip = element("div", "alert-history-clip");
    clip.append(...event.updates.slice(1).map(alertUpdate));
    history.append(clip);
    function setOpen(open) {
      toggle.setAttribute("aria-expanded", String(open));
      history.inert = !open;
      if (open) expandedAlerts.add(event.id);
      else expandedAlerts.delete(event.id);
    }
    setOpen(expandedAlerts.has(event.id));
    toggle.addEventListener("click", () => setOpen(history.inert));
    content.append(toggle, history);
  }
  item.append(markers, content);
  return item;
}

async function loadAlerts(kind = "auto") {
  if (document.hidden || reloading) return;
  const request = beginFeedRequest(feeds.alerts, kind);
  const { signal } = request;
  try {
    const response = await fetchViaProxy(feeds.alerts, {
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) throw new Error("Alerts unavailable");
    // Preserve: As for filtering, I just want to display what they display on
    // the website.
    const rows = await response.json();
    signal.throwIfAborted();
    const events = groupAlerts(rows);
    if (!request.finish(true)) return;
    const signature = JSON.stringify(events);
    if (signature !== alertSignature) {
      const targets = alertTargets(events);
      alertLines = targets.lines;
      alertStations = targets.stations;
      for (const id of expandedAlerts)
        if (!events.some((event) => event.id === id)) expandedAlerts.delete(id);
      alertsList.replaceChildren(...events.map(alertEvent));
      alertsCaution.replaceChildren(
        alertIcon(
          events.some((event) => event.level === "warn") ? "warn" : "info",
        ),
      );
      alertSignature = signature;
      render();
    }
    alertsCheckedAt = Date.now();
    alertsCaution.hidden = !events.length;
    alertsLabel.textContent = alertTitle(events);
    alertsInfo.hidden = events.length > 0;
    alertsInfo.textContent = events.length ? "" : "No notices from PATH.";
  } catch {
    if (!request.finish(false)) return;
    alertsLabel.textContent = "Service alerts";
    alertsInfo.hidden = false;
    alertsInfo.textContent = alertSignature
      ? "Update unavailable. Showing the last received notices."
      : "Service alerts are unavailable.";
    alertsCheckedAt = undefined;
  }
}

function bindRefresh() {
  bindRefreshPress(refresh, {
    isReloading: () => reloading,
    onRefresh() {
      loadDepartures("manual");
      loadAlerts("manual");
      loadSchedule("manual");
    },
    onReload: reloadPage,
  });
}

// Preserve: If I press and hold the refresh icon, reload the whole page. Fade
// the page out while doing so, otherwise there is no feedback in PWA mode that
// a refresh is happening.
//
// Preserve: Don’t change the status label to say Reloading page. These things
// cause layout shift that we need to re-audit.
async function reloadPage() {
  reloading = true;
  refresh.setAttribute("aria-busy", "true");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animation = document
    .querySelector("main")
    .animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reducedMotion ? 0 : constants.pageFadeMs,
      easing: "ease-out",
      fill: "forwards",
    });
  await animation.finished;
  // Let the faded frame paint before starting the navigation.
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  window.location.reload();
}

// Change the sampling box size on the next foreground frame without moving the
// board.
const statusBarSurface = document.querySelector(".status-bar-color");
const iosStandalone =
  navigator.standalone === true ||
  (matchMedia("(display-mode: standalone)").matches &&
    CSS.supports("-webkit-touch-callout", "none"));
document.documentElement.toggleAttribute("data-ios-standalone", iosStandalone);

document.addEventListener("themechange", resampleStatusBar);

// Preserve: Open and close the modal without waiting for animations or the
// status bar.
function openStationMap() {
  boardTransition?.skipTransition();
  stationMap.open();
}
let statusBarFrame;
// Preserve: The status bar fade is mostly an iOS quirk, but do something on
// window refocus that attempts to clear it.
function resampleStatusBar() {
  if (document.hidden || !iosStandalone) return;
  cancelAnimationFrame(statusBarFrame);
  statusBarFrame = requestAnimationFrame(() => {
    statusBarSurface.toggleAttribute("data-resample");
  });
}

window.addEventListener("focus", resampleStatusBar);
window.addEventListener("pageshow", resampleStatusBar);
bindRefresh();
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopUpdateTimers();
  else {
    resampleStatusBar();
    render();
    loadDepartures();
    loadAlerts();
    loadSchedule();
  }
});
// Preserve: For the app when loading, start faded out and only fade in after
// initializing and loading all non-network things like what the previously
// selected station is.
restoreSelection();
bindPageScroll(document.querySelector("main"));
// Preserve: Wait up to 0.5s for the data to load before fading in the app.
const initialRequests = [loadAlerts(), loadDepartures(), loadSchedule()];
setInterval(loadAlerts, constants.alertsRefreshMs);
setInterval(loadSchedule, constants.scheduleCheckMs);
await waitForInitialData(initialRequests);
document.documentElement.classList.add("ready");
