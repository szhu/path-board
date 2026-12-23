import type { AlertEvent, AlertLevel, AlertUpdate } from "./alerts.ts";
import type { TrainRow } from "./board-model.ts";
import type { Heading } from "./data/path.ts";
import type {
  Departure,
  DepartureFeed,
  KeyedDeparture,
} from "./departure-types.ts";
import type { Timetable } from "./schedule.ts";
import type { DirectedService } from "./stations.ts";
import { required } from "./invariants.ts";

type Board = ReturnType<typeof setupBoard> & {
  departures?: KeyedDeparture[];
  mergedSignature?: string;
  signature?: string;
  station?: string;
};
type RowAlert = NonNullable<TrainRow["alert"]>;
import {
  alertMessageParts,
  alertMessageText,
  alertTargets,
  alertTitle,
  groupAlerts,
} from "./alerts.ts";
import { clockFormat, routeFill, timeFormat } from "./board-format.ts";
import { projectBoard } from "./board-model.ts";
import { animateTrainRows, rowMotion } from "./board-motion.ts";
import { constants } from "./constants.ts";
import { feeds } from "./data/feeds.ts";
import { parseDepartures } from "./departures.ts";
import {
  beginFeedRequest,
  departureRefreshDelay,
  waitForInitialData,
} from "./feeds.ts";
import { bindPageScroll } from "./page-scroll.ts";
import { fetchViaProxy } from "./proxy.ts";
import { bindRefreshPress } from "./refresh-press.ts";
import {
  corroboratedLines,
  prepareTimetable,
  unzipTimetable,
} from "./schedule.ts";
import { setupStationMap } from "./station-map.ts";
import {
  departureDirection,
  directionFilterDiffers,
  directionFilterName,
  directionNames,
  lines,
  matchesDirectedServices,
  servicesInDirection,
  setRangeLabel,
  stationNames,
  validStationPath,
} from "./stations.ts";
import { predictionDisclaimer, rowOrderChanged } from "./train-rows.ts";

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
const mapTrigger = required(
  document.querySelector<HTMLButtonElement>("#primary"),
);
const mapDialog = required(
  document.querySelector<HTMLDialogElement>("#station-map"),
);
const primaryName = required(
  document.querySelector<HTMLElement>("#primary-name"),
);
const template = required(
  document.querySelector<HTMLTemplateElement>("#station-board"),
);
const filterBar = required(
  document.querySelector<HTMLElement>("#destination-filter"),
);
const filterSlot = required(filterBar.parentElement);
const filterLabel = required(
  document.querySelector<HTMLElement>("#destination-filter-label"),
);
const switchDestinationMode = required(
  document.querySelector<HTMLButtonElement>("#switch-destination-mode"),
);
const clearDestination = required(
  document.querySelector<HTMLButtonElement>("#clear-destination"),
);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const directionIcon = required(
  document.querySelector<HTMLTemplateElement>("#route-direction-icon"),
);
const cautionIcon = required(
  document.querySelector<HTMLTemplateElement>("#route-caution-icon"),
);
const infoIcon = required(
  document.querySelector<HTMLTemplateElement>("#route-info-icon"),
);
function alertIcon(level: AlertLevel) {
  return (level === "warn" ? cautionIcon : infoIcon).content.cloneNode(true);
}
const refresh = required(document.querySelector<HTMLButtonElement>(".refresh"));
const clock = required(document.querySelector<HTMLTimeElement>("#clock"));
const predictionNote = required(
  document.querySelector<HTMLElement>("#prediction-note"),
);
const status = required(document.querySelector<HTMLElement>("#feed-status"));
const boardContainer = required(
  document.querySelector<HTMLElement>(".station-boards"),
);
const boards = new Map<string, Board>();
let data: DepartureFeed | undefined;
let timetable: Timetable | undefined;
let scheduleCheckedAt = 0;
let alertLines = new Map<string, AlertLevel>();
let alertStations = new Map<string, AlertLevel>();
let failed = false;
let reloading = false;
let timeOffset = 0;
let selection: string[] = [];
let destinationFilter = "";
let filterHeading: Heading | "" = "";
let filterStation = "";
let filterServices: DirectedService[] = [];
let filterMode: "terminal" | "direction" = "terminal";

function hasDirectionAlternative() {
  return directionFilterDiffers(filterServices, destinationFilter, selection);
}

function filtersByDirection() {
  return filterMode === "direction" && filterServices.length > 0;
}

// Preserve: Tap a terminal stop to filter for it across all shown boards.
function matchesFilter(
  train: Departure,
  terminal = destinationFilter,
  services = filtersByDirection() ? filterServices : null,
) {
  return services
    ? matchesDirectedServices(services, train.target, train.line)
    : train.target === terminal;
}

let boardTransition: ViewTransition | undefined;

function animateBoardChange(update: () => void) {
  if (
    Reflect.has(document, "startViewTransition") &&
    !reducedMotion.matches &&
    getComputedStyle(mapDialog).display === "none"
  ) {
    const transition = document.startViewTransition(update);
    boardTransition = transition;
    const clear = () => {
      if (boardTransition === transition) boardTransition = undefined;
    };
    void transition.finished.then(clear, clear);
  } else update();
}

function setDestinationFilter(
  code: string | null | undefined,
  direction: string | null | undefined = "",
  anchor: string | null | undefined = "",
  save = false,
) {
  destinationFilter = code && Object.hasOwn(stationNames, code) ? code : "";
  filterHeading =
    destinationFilter && direction && Object.hasOwn(directionNames, direction)
      ? (direction as Heading)
      : "";
  filterStation =
    destinationFilter && anchor && Object.hasOwn(stationNames, anchor)
      ? anchor
      : "";
  // Preserve: The filter is basically for line + direction. One is no longer
  // always a subset of the other.
  filterServices = servicesInDirection(filterStation, filterHeading);
  const byDirection = filtersByDirection();
  filterBar.hidden = !destinationFilter;
  filterLabel.textContent = destinationFilter
    ? byDirection
      ? directionFilterName(
          filterHeading as Heading,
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
function applyDestinationFilter(
  code: string | null,
  direction: string | undefined,
  anchor: string,
  mode = filterMode,
) {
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

function changeDestination(
  code: string | null,
  direction: string | undefined,
  anchor: string,
  fromKeyboard: boolean,
) {
  const previous = destinationFilter;
  applyDestinationFilter(code, direction, anchor);
  if (fromKeyboard) {
    const focus = destinationFilter
      ? clearDestination
      : (document.querySelector<HTMLElement>(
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

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setupBoard(code: string) {
  const mount = element("div", "station-board");
  mount.style.viewTransitionName = "station-" + code;
  mount.append(template.content.cloneNode(true));
  const title = required(mount.querySelector("h2"));
  title.id = "board-" + code + "-title";
  required(mount.querySelector("section")).setAttribute(
    "aria-labelledby",
    title.id,
  );
  const stationBadge = required(
    mount.querySelector<HTMLButtonElement>(".station-alert"),
  );
  stationBadge.setAttribute(
    "aria-label",
    "Show service alerts for " + stationNames[code],
  );
  stationBadge.addEventListener("click", revealAlerts);
  return {
    empty: required(mount.querySelector<HTMLElement>(".empty")),
    list: required(mount.querySelector<HTMLElement>(".departures")),
    mount,
    stationBadge,
    title,
    unit: required(title.closest<HTMLElement>(".unit")),
  };
}

const stationMap = setupStationMap({
  onDrop(range) {
    animateBoardChange(() => setSelection(range, true));
  },
  onNeighbor(code) {
    const first = required(selection[0]);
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

function setSelection(codes: string[], save = false) {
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
    boardContainer.append(required(boards.get(code)).mount);
  }
  setRangeLabel(primaryName, selection);
  stationMap.update(selection);

  if (save) {
    const url = new URL(window.location.href);
    url.searchParams.set("station", required(selection[0]));
    if (selection.length > 1) url.searchParams.set("path", selection.join(","));
    else url.searchParams.delete("path");
    if (clearFilter)
      for (const key of ["destination", "heading", "filter", "from"])
        url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
    try {
      storage.setItem("path-station-view", required(selection[0]));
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
  if (station && Object.hasOwn(stationNames, station)) {
    const path = (linkedStation ? params.get("path") : savedPath)?.split(",");
    setSelection(
      validStationPath(path) && path[0] === station ? path : [station],
    );
  }
  setDestinationFilter(
    target,
    heading || departureDirection(anchor ?? "", target ?? null),
    anchor,
  );
  render();
}

function routeMarkers(
  color: string | null,
  direction: string | undefined,
  alert: RowAlert | undefined,
  interactive = true,
) {
  const route = element("span", "route");
  route.setAttribute("aria-hidden", "true");
  if (direction) {
    route.dataset["direction"] = direction;
    route.append(directionIcon.content.cloneNode(true));
  }
  if (color) route.style.setProperty("--route", routeFill(color));
  else route.setAttribute("data-unknown", "");
  const markers = element("span", "route-markers");
  markers.append(route);
  if (alert) {
    const badge = element(interactive ? "button" : "span", "route-alert-badge");
    badge.append(alertIcon(alert.level));
    if (badge instanceof HTMLButtonElement) {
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
}: TrainRow) {
  const row = element("li", "train");
  row.dataset["rowKey"] = rowKey;
  row.toggleAttribute("data-unconfirmed", unconfirmed);
  const filterable =
    train.target !== null && Object.hasOwn(stationNames, train.target);
  const name = element(
    filterable ? "button" : "span",
    "destination",
    train.name || "?",
  );
  if (!train.name) name.title = "Destination unavailable";
  if (name instanceof HTMLButtonElement && train.target !== null) {
    name.type = "button";
    name.dataset["target"] = train.target;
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
    const icon = required(
      document.querySelector<HTMLTemplateElement>("#scheduled-icon"),
    ).content.cloneNode(true);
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

function renderBoard(
  board: Board,
  code: string,
  now: number,
  healthyLines: Map<string, number>,
  matchesPreviousFilter?: (train: Departure) => boolean,
) {
  const level = alertStations.get(code) ?? "";
  board.stationBadge.hidden = !level;
  if (board.stationBadge.dataset["level"] !== level) {
    board.stationBadge.dataset["level"] = level;
    board.stationBadge.replaceChildren(...(level ? [alertIcon(level)] : []));
  }

  const previous = board.departures ?? [];
  const { departures, mergedSignature, nextChangeAt, notice, trains } =
    projectBoard({
      alertLines,
      code,
      data,
      failed,
      filterActive: Boolean(destinationFilter),
      healthyLines,
      matchesFilter,
      now,
      previous,
      previousSignature: board.mergedSignature,
      timetable,
    });
  board.departures = departures;
  board.mergedSignature = mergedSignature;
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
    const before = new Map<string, number>();
    if (animate) {
      const top = board.list.getBoundingClientRect().top;
      for (const row of board.list.children) {
        if (row instanceof HTMLElement && row.getClientRects().length)
          before.set(
            required(row.dataset["rowKey"]),
            row.getBoundingClientRect().top - top,
          );
      }
      for (const animation of board.unit.getAnimations()) animation.cancel();
    }

    board.signature = signature;
    board.station = code;
    board.title.textContent = required(stationNames[code]);
    board.list.setAttribute("aria-label", stationNames[code] + " departures");
    const focused = document.activeElement?.closest<HTMLElement>(".train");
    const focusedName =
      focused && board.list.contains(focused) ? focused.dataset["rowKey"] : "";
    const rows = trains.map(trainRow);
    board.list.replaceChildren(...rows);
    rows
      .find((row) => row.dataset["rowKey"] === focusedName)
      ?.querySelector<HTMLElement>(".destination[data-target]")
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

let countdownTimer: ReturnType<typeof setTimeout> | undefined;
let departuresTimer: ReturnType<typeof setTimeout> | undefined;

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

function render(matchesPreviousFilter?: (train: Departure) => boolean) {
  if (reloading) return;
  const now = Date.now() + timeOffset;
  const healthyLines = corroboratedLines(data?.stations, timetable, now);
  const displayed = selection.map((code) =>
    renderBoard(
      required(boards.get(code)),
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
  refresh.dataset["state"] = label === "Live" ? "live" : "other";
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
      console.warn(
        "Could not load PATH timetable:",
        error instanceof Error ? error.message : error,
      );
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
    const serverTime = Date.parse(response.headers.get("Date") ?? "");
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
      // Reload can begin while the request awaits a response.
      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (!reloading) refresh.removeAttribute("aria-busy");
      render();
    }
  }
}

const alertsToggle = required(
  document.querySelector<HTMLButtonElement>("#alerts-toggle"),
);
const alertsLabel = required(
  document.querySelector<HTMLElement>("#alerts-label"),
);
const alertsCaution = required(
  document.querySelector<HTMLElement>("#alerts-caution"),
);

const alertsPanel = required(
  document.querySelector<HTMLElement>("#alerts-panel"),
);
const alertsInfo = required(
  document.querySelector<HTMLElement>("#alerts-info"),
);
const alertsList = required(
  document.querySelector<HTMLElement>("#alerts-list"),
);
let alertSignature: string | undefined;
let alertsCheckedAt: number | undefined;

function setAlertsOpen(open: boolean) {
  alertsPanel.inert = !open;
  alertsToggle.setAttribute("aria-expanded", String(open));
  if (
    open &&
    (alertsCheckedAt === undefined ||
      Date.now() - alertsCheckedAt >= constants.alertsRefreshMs)
  )
    void loadAlerts("manual");
}

alertsToggle.addEventListener("click", () => setAlertsOpen(alertsPanel.inert));

// Preserve: For lines mentioned in service alerts, show a small uncolored
// caution badge next to the circle. When you click it, open service alerts,
// smooth scrolling to show all of them.
async function revealAlerts() {
  setAlertsOpen(true);
  await new Promise<number>(requestAnimationFrame);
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

const expandedAlerts = new Set<string>();
function alertMarker(line: (typeof lines)[number], level: AlertLevel) {
  return routeMarkers(line.color, "", { level, line: line.code }, false);
}

function alertUpdate({ message, timestamp }: AlertUpdate) {
  const content = element("div", "alert-update");
  const time = timestamp ? timeFormat.format(timestamp) : null;
  content.append(
    time
      ? element("time", "alert-time", time + " ET")
      : element("span", "alert-time", "?"),
  );
  for (const { text, href } of alertMessageParts(
    alertMessageText(message, time ?? undefined),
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

function alertEvent(event: AlertEvent) {
  const item = document.createElement("li");
  item.dataset["level"] = event.level;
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
  content.append(alertUpdate(required(event.updates[0])));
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
    function setOpen(open: boolean) {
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
      void loadDepartures("manual");
      void loadAlerts("manual");
      void loadSchedule("manual");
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
  const animation = required(document.querySelector("main")).animate(
    [{ opacity: 1 }, { opacity: 0 }],
    {
      duration: reducedMotion ? 0 : constants.pageFadeMs,
      easing: "ease-out",
      fill: "forwards",
    },
  );
  await animation.finished;
  // Let the faded frame paint before starting the navigation.
  await new Promise<number>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  window.location.reload();
}

// Change the sampling box size on the next foreground frame without moving the
// board.
const statusBarSurface = required(
  document.querySelector<HTMLElement>(".status-bar-color"),
);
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
let statusBarFrame = 0;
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
    void loadDepartures();
    void loadAlerts();
    void loadSchedule();
  }
});
// Preserve: For the app when loading, start faded out and only fade in after
// initializing and loading all non-network things like what the previously
// selected station is.
restoreSelection();
bindPageScroll(required(document.querySelector("main")));
// Preserve: Wait up to 0.5s for the data to load before fading in the app.
const initialRequests = [loadAlerts(), loadDepartures(), loadSchedule()];
setInterval(loadAlerts, constants.alertsRefreshMs);
setInterval(loadSchedule, constants.scheduleCheckMs);
await waitForInitialData(initialRequests);
document.documentElement.classList.add("ready");
