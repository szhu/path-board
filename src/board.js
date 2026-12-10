import { constants } from "./constants.js";
import { bindPageScroll } from "./page-scroll.js";
import { setupStationMap } from "./station-map.js";
import {
  adjacentStations,
  departureDirection,
  routes,
  stationNames,
} from "./stations.js";
import { matchTrainRows } from "./train-rows.js";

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

const mapTrigger = document.querySelector("#primary");
const primaryName = document.querySelector("#primary-name");
const template = document.querySelector("#station-board");
const filterBar = document.querySelector("#destination-filter");
const filterLabel = document.querySelector("#destination-filter-label");
const switchDestinationMode = document.querySelector(
  "#switch-destination-mode",
);
const clearDestination = document.querySelector("#clear-destination");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const directionIcon = document.querySelector("#route-direction-icon");
const cautionIcon = document.querySelector("#route-caution-icon");
const refresh = document.querySelector(".refresh");
const clock = document.querySelector("#clock");
const status = document.querySelector("#feed-status");
const ticker = status.parentElement;
const timeOptions = {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
};
const timeFormat = new Intl.DateTimeFormat("en-US", timeOptions);
const clockFormat = new Intl.DateTimeFormat("en-US", {
  ...timeOptions,
  second: "2-digit",
});
const freshnessLimit = 4 * 60_000;
let data;
let lineByColor = new Map();
let alertLines = new Set();
const lines = routes.map((stops) => {
  const ends = [stops[0], stops.at(-1)];
  return { code: ends.join("-"), ends, stops };
});

function identifyLines(stations) {
  const candidates = new Map();
  for (const [station, board] of Object.entries(stations)) {
    for (const { target, color } of board?.departures ?? []) {
      if (!color) continue;
      const possible = lines.filter(
        (line) => line.stops.includes(station) && line.ends.includes(target),
      );
      if (!possible.length) continue;
      const previous = candidates.get(color) ?? lines;
      candidates.set(
        color,
        previous.filter((line) => possible.includes(line)),
      );
    }
  }
  return new Map(
    [...candidates]
      .filter(([, matches]) => matches.length === 1)
      .map(([color, [line]]) => [color, line.code]),
  );
}

let failed = false;
let loading = false;
let reloading = false;
let timeOffset = 0;
let primary;
let secondary = "";
const directionNames = {
  down: "Southbound",
  left: "Westbound",
  right: "Eastbound",
  up: "Northbound",
};
let destinationFilter = "";
let filterHeading = "";
let filterMode = "terminal";

function filtersByDirection() {
  return filterMode === "direction" && Boolean(filterHeading);
}

// Preserve: Tap a terminal stop to filter for it across all shown boards.
function matchesFilter(target, direction) {
  return filtersByDirection()
    ? direction === filterHeading
    : target === destinationFilter;
}

function animateBoardChange(update) {
  if (document.startViewTransition && !reducedMotion.matches)
    document.startViewTransition(update);
  else update();
}

function setDestinationFilter(code, direction = "", save = false) {
  destinationFilter = Object.hasOwn(stationNames, code) ? code : "";
  filterHeading =
    destinationFilter && Object.hasOwn(directionNames, direction)
      ? direction
      : "";
  const byDirection = filtersByDirection();
  filterBar.hidden = !destinationFilter;
  filterLabel.textContent = destinationFilter
    ? (byDirection
        ? directionNames[filterHeading]
        : stationNames[destinationFilter]) + " only"
    : "";
  switchDestinationMode.hidden = !filterHeading;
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
    if (byDirection) url.searchParams.set("filter", "direction");
    else url.searchParams.delete("filter");
    window.history.replaceState(null, "", url);
    try {
      // Preserve: What I want to persist when the filter is cleared is whether
      // we filter by direction or by terminal stop, not which direction or
      // which terminal stop.
      localStorage.setItem("path-filter-mode", filterMode);
      if (destinationFilter)
        localStorage.setItem("path-destination-filter", destinationFilter);
      else localStorage.removeItem("path-destination-filter");
      if (filterHeading)
        localStorage.setItem("path-filter-heading", filterHeading);
      else localStorage.removeItem("path-filter-heading");
    } catch {
      // The URL still records the filter.
    }
  }
}

function changeDestination(code, direction, fromKeyboard) {
  const previous = destinationFilter;
  animateBoardChange(() => {
    setDestinationFilter(code, direction, true);
    render();
    if (fromKeyboard) {
      const focus = destinationFilter
        ? clearDestination
        : (document.querySelector(
            '.destination[data-target="' + CSS.escape(previous) + '"]',
          ) ?? mapTrigger);
      focus.focus({ preventScroll: true });
    }
  });
}

clearDestination.addEventListener("click", (event) =>
  changeDestination("", "", !event.detail),
);
switchDestinationMode.addEventListener("click", () =>
  animateBoardChange(() => {
    filterMode = filtersByDirection() ? "terminal" : "direction";
    setDestinationFilter(destinationFilter, filterHeading, true);
    render();
  }),
);

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setupBoard(slot) {
  const mount = document.querySelector("#" + slot);
  mount.append(template.content.cloneNode(true));
  const title = mount.querySelector("h2");
  title.id = slot + "-title";
  mount.querySelector("section").setAttribute("aria-labelledby", title.id);
  return {
    empty: mount.querySelector(".empty"),
    list: mount.querySelector(".departures"),
    mount,
    title,
    unit: title.closest(".unit"),
  };
}

const primaryBoard = setupBoard("primary-board");
const adjacentBoard = setupBoard("adjacent-board");
const stationMap = setupStationMap({
  onDrop(origin, destination) {
    animateBoardChange(() => setSelection(origin, destination, true));
  },
  onNeighbor(code) {
    animateBoardChange(() =>
      setSelection(primary, secondary === code ? "" : code, true),
    );
  },
  onStation(code) {
    animateBoardChange(() => setSelection(code, "", true));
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

function setSelection(code, nearby = "", save = false) {
  const nextSecondary = adjacentStations(code).includes(nearby) ? nearby : "";
  const sameStations =
    (primary === code && secondary === nextSecondary) ||
    (primary === nextSecondary && secondary === code);
  // Preserve: The terminal stop filter should clear when selecting a new set of
  // stations!
  const clearFilter = save && !sameStations;
  if (clearFilter) setDestinationFilter("");

  primary = code;
  secondary = nextSecondary;
  primaryName.textContent = secondary
    ? stationNames[primary] + " + " + stationNames[secondary]
    : stationNames[primary];
  primaryBoard.mount.hidden = false;
  adjacentBoard.mount.hidden = !secondary;
  stationMap.update(primary, secondary);
  if (save) {
    const url = new URL(window.location.href);
    url.searchParams.set("station", primary);
    if (secondary) url.searchParams.set("adjacent", secondary);
    else url.searchParams.delete("adjacent");
    if (clearFilter) {
      for (const key of ["destination", "heading", "filter"])
        url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
    try {
      localStorage.setItem("path-station-view", primary);
      if (secondary) localStorage.setItem("path-adjacent-station", secondary);
      else localStorage.removeItem("path-adjacent-station");
      if (clearFilter) {
        localStorage.removeItem("path-destination-filter");
        localStorage.removeItem("path-filter-heading");
      }
    } catch {
      // The URL still records the current selection.
    }
  }
  render();
}

function restoreSelection() {
  const params = new URLSearchParams(window.location.search);
  const linked = params.get("station");
  let savedStation;
  let savedAdjacent;
  let savedDestination;
  let savedHeading;
  try {
    savedStation = localStorage.getItem("path-station-view");
    savedAdjacent = localStorage.getItem("path-adjacent-station");
    savedDestination = localStorage.getItem("path-destination-filter");
    savedHeading = localStorage.getItem("path-filter-heading");
    if (localStorage.getItem("path-filter-mode") === "direction")
      filterMode = "direction";
  } catch {
    // Start from the URL when storage is unavailable.
  }
  const linkedStation = Object.hasOwn(stationNames, linked);
  const linkedFilter = params.has("destination");
  const station = linkedStation ? linked : savedStation;
  const nearby = linkedStation ? params.get("adjacent") : savedAdjacent;
  const target =
    linkedStation || linkedFilter
      ? params.get("destination")
      : savedDestination;
  const heading =
    linkedStation || linkedFilter ? params.get("heading") : savedHeading;
  if (linkedFilter)
    filterMode =
      params.get("filter") === "direction" ? "direction" : "terminal";
  setDestinationFilter(
    target,
    heading ||
      departureDirection(station, target) ||
      departureDirection(nearby, target),
  );
  if (Object.hasOwn(stationNames, station)) setSelection(station, nearby);
}

function trainRow({ train, minutes, departed, caution, direction, rowKey }) {
  const row = element("li", "train");
  row.dataset.rowKey = rowKey;
  const route = element("span", "route");
  route.setAttribute("aria-hidden", "true");
  if (direction) {
    route.dataset.direction = direction;
    route.append(directionIcon.content.cloneNode(true));
  }
  if (train.color) route.style.setProperty("--route", train.color);
  const filterable = Object.hasOwn(stationNames, train.target);
  const name = element(
    filterable ? "button" : "span",
    "destination",
    train.name,
  );
  if (filterable) {
    name.type = "button";
    name.dataset.target = train.target;
    name.setAttribute(
      "aria-pressed",
      String(
        Boolean(destinationFilter) && matchesFilter(train.target, direction),
      ),
    );
    name.addEventListener("click", (event) =>
      changeDestination(
        destinationFilter && matchesFilter(train.target, direction)
          ? ""
          : train.target,
        direction,
        !event.detail,
      ),
    );
  }
  const eta = element("span", "eta");
  if (departed) {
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
  const markers = element("span", "route-markers");
  markers.append(route);
  if (caution) {
    const badge = element("button", "route-caution");
    badge.append(cautionIcon.content.cloneNode(true));
    badge.type = "button";
    badge.setAttribute("aria-label", "Show service alerts for " + caution);
    badge.setAttribute("aria-controls", "alerts-panel");
    badge.addEventListener("click", revealAlerts);
    markers.append(badge);
  }
  row.append(markers, name, eta);
  return row;
}

// Ignore subpixel changes in row position or board height. Reviewed 2026-12.
const minAnimationMovementPx = 1;
const rowMotion = {
  duration: constants.boardAnimationMs,
  easing: "ease-in-out",
};

function animateRefreshedRows(board, rows, before, oldHeight) {
  const top = board.list.getBoundingClientRect().top;
  for (const row of rows) {
    if (!row.getClientRects().length) continue;
    const oldTop = before.get(row.dataset.rowKey);
    if (oldTop === undefined)
      row.animate([{ opacity: 0 }, { opacity: 1 }], rowMotion);
    else {
      const offset = oldTop - (row.getBoundingClientRect().top - top);
      if (Math.abs(offset) >= minAnimationMovementPx)
        row.animate(
          [
            { transform: "translateY(" + offset + "px)" },
            { transform: "none" },
          ],
          rowMotion,
        );
    }
  }
  const height = board.unit.getBoundingClientRect().height;
  if (Math.abs(oldHeight - height) >= minAnimationMovementPx) {
    board.unit.animate(
      [{ height: oldHeight + "px" }, { height: height + "px" }],
      rowMotion,
    );
  }
}

function renderBoard(board, code, now, animateRows) {
  const station = data?.stations[code];
  const delayed = Boolean(
    station?.updatedAt && now - station.updatedAt > freshnessLimit,
  );
  const trains =
    !station || delayed
      ? []
      : station.departures
          .map((train) => {
            const line = lineByColor.get(train.color);
            return {
              caution: alertLines.has(line) ? line : undefined,
              // Preserve: Keep rows getting aged out but show that they are
              // getting aged out by saying Left or Departed.
              departed: train.expiresAt < now,
              direction: departureDirection(
                code,
                train.target,
                lines.find((item) => item.code === line)?.stops,
              ),
              minutes: Math.max(
                0,
                Math.round((train.arrivesAt - now) / 60_000),
              ),
              rowKey: String(train.rowKey),
              train,
            };
          })
          .filter(
            (row) =>
              !destinationFilter ||
              matchesFilter(row.train.target, row.direction),
          )
          .slice(0, 4);
  let notice = "";
  if (!data && !failed) notice = "Connecting to PATH…";
  else if (delayed) notice = "Predictions are out of date.";
  else if (!station || (failed && !trains.length))
    notice = "Live predictions unavailable.";
  else if (!trains.length)
    notice = destinationFilter
      ? filtersByDirection()
        ? "No upcoming " +
          directionNames[filterHeading].toLowerCase() +
          " trains."
        : "No upcoming trains to " + stationNames[destinationFilter] + "."
      : "No upcoming trains in the feed.";
  const signature = JSON.stringify([
    code,
    destinationFilter,
    filterMode,
    filterHeading,
    trains,
    notice,
  ]);
  if (board.signature !== signature) {
    const animate = animateRows && board.station === code;
    const oldHeight = animate ? board.unit.getBoundingClientRect().height : 0;
    const before = new Map();
    if (animate) {
      const top = board.list.getBoundingClientRect().top;
      for (const row of board.list.children) {
        if (row.getClientRects().length)
          before.set(row.dataset.rowKey, row.getBoundingClientRect().top - top);
      }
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
    if (animate) animateRefreshedRows(board, rows, before, oldHeight);
  }
  return delayed || Boolean(data && !station);
}

function render(animateRows = false) {
  if (reloading) return;
  const now = Date.now() + timeOffset;
  const primaryDelayed =
    primary && renderBoard(primaryBoard, primary, now, animateRows);
  const adjacentDelayed =
    secondary && renderBoard(adjacentBoard, secondary, now, animateRows);
  // Preserve: Omit the time when we couldn’t refresh so that the layout
  // definitely accommodates it.
  clock.hidden = failed;
  const label = failed
    ? "Couldn’t refresh"
    : primaryDelayed || adjacentDelayed
      ? "Feed delayed"
      : data
        ? "Live"
        : "Connecting";
  if (status.textContent !== label) status.textContent = label;
  ticker.dataset.state = label === "Live" ? "live" : "other";
}

function parseStation(station, now) {
  if (!Array.isArray(station?.destinations)) return null;
  const departures = [];
  let updatedAt = 0;
  for (const direction of station.destinations) {
    for (const message of direction.messages ?? []) {
      const { headSign, secondsToArrival, lastUpdated, lineColor, target } =
        message;
      const updated = Date.parse(lastUpdated);
      if (!Number.isFinite(updated) || updated > now + 30_000) continue;
      updatedAt = Math.max(updated, updatedAt);
      const seconds = Number(secondsToArrival);
      if (
        updated < now - freshnessLimit ||
        !headSign ||
        secondsToArrival == null ||
        secondsToArrival === "" ||
        !Number.isFinite(seconds) ||
        seconds < 0
      )
        continue;
      departures.push({
        arrivesAt: updated + seconds * 1000,
        color: /^[0-9a-f]{6}$/i.test(lineColor) ? "#" + lineColor : null,
        expiresAt: updated + Math.max(65, seconds + 25) * 1000,
        name: headSign,
        target,
      });
    }
  }
  departures.sort((a, b) => a.arrivesAt - b.arrivesAt);
  return { departures, updatedAt };
}

function parseDepartures(feed, checkedAt) {
  if (!Array.isArray(feed?.results)) throw new Error("Invalid PATH response");
  const stations = Object.fromEntries(
    Object.keys(stationNames).map((code) => [
      code,
      parseStation(
        feed.results.find((station) => station.consideredStation === code),
        checkedAt,
      ),
    ]),
  );
  if (!Object.values(stations).some(Boolean))
    throw new Error("Stations missing from PATH response");
  return { checkedAt, stations };
}

function parseAlerts(rows) {
  if (!Array.isArray(rows)) throw new Error("Invalid alerts feed");
  return rows.map((row) => {
    const message = row?.SentMessage?.trim();
    if (!message) throw new Error("Missing alert message");
    const timestamp = Number(row.sentdate2?.match(/\d+/)?.[0]) || 0;
    return { message, timestamp };
  });
}

async function loadDepartures() {
  if (loading || reloading || document.hidden) return;
  loading = true;
  refresh.setAttribute("aria-busy", "true");
  let animateRows = false;
  try {
    const response = await fetch("/api/departures", {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Feed unavailable");
    const serverTime = Date.parse(response.headers.get("Date"));
    if (Number.isFinite(serverTime)) timeOffset = serverTime - Date.now();
    const feed = await response.json();
    const next = parseDepartures(feed, Date.now() + timeOffset);
    if (next.checkedAt !== data?.checkedAt) {
      const recent = data && next.checkedAt - data.checkedAt <= 90_000;
      for (const [code, station] of Object.entries(next.stations)) {
        if (!station) continue;
        station.departures = matchTrainRows(
          recent ? (data.stations[code]?.departures ?? []) : [],
          station.departures,
        );
      }
      animateRows =
        Boolean(data) &&
        !document.hidden &&
        !reducedMotion.matches &&
        !document.activeViewTransition;
      data = next;
    }
    lineByColor = identifyLines(data.stations);
    // Preserve: Display the time departures were last retrieved, rather than
    // the current time.
    clock.textContent = clockFormat.format(data.checkedAt) + " ET";
    clock.dateTime = new Date(data.checkedAt).toISOString();
    failed = false;
  } catch {
    failed = true;
  } finally {
    loading = false;
    if (!reloading) refresh.removeAttribute("aria-busy");
    render(animateRows);
  }
}

const alertsToggle = document.querySelector("#alerts-toggle");
const alertsPanel = document.querySelector("#alerts-panel");
const alertsInfo = document.querySelector("#alerts-info");
const alertsList = document.querySelector("#alerts-list");
let alertsPending = false;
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
    loadAlerts();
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

async function loadAlerts() {
  if (alertsPending || document.hidden || reloading) return;
  alertsPending = true;
  try {
    const response = await fetch("/api/alerts", {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Alerts unavailable");
    // Preserve: As for filtering, I just want to display what they display on
    // the website.
    const notices = parseAlerts(await response.json());
    const signature = JSON.stringify(notices);
    if (signature !== alertSignature) {
      alertsList.replaceChildren(
        ...notices.map((notice) => {
          const item = document.createElement("li");
          if (notice.timestamp)
            item.append(
              element(
                "time",
                "alert-time",
                timeFormat.format(notice.timestamp) + " ET",
              ),
            );
          const body = notice.timestamp
            ? notice.message.replace(/^\d{1,2}:\d{2} [AP]M:\s*/i, "")
            : notice.message;
          item.append(document.createTextNode(body));
          return item;
        }),
      );
      const mentioned = new Set(
        notices
          .flatMap(
            (notice) =>
              notice.message
                .toUpperCase()
                .match(/\b[A-Z0-9]+\s*[-–—]\s*[A-Z0-9]+\b/g) ?? [],
          )
          .map((code) =>
            code
              .replace(/\s/g, "")
              .replace(/[–—]/g, "-")
              .replace(/\b33\b/g, "33S"),
          ),
      );
      alertLines = new Set(
        lines
          .filter(
            (route) =>
              mentioned.has(route.code) ||
              mentioned.has([route.ends[1], route.ends[0]].join("-")),
          )
          .map((line) => line.code),
      );
      alertSignature = signature;
      render();
    }
    alertsCheckedAt = Date.now();
    alertsToggle.textContent =
      notices.length +
      (notices.length === 1 ? " service alert" : " service alerts");
    alertsInfo.hidden = notices.length > 0;
    alertsInfo.textContent = notices.length ? "" : "No notices from PATH.";
  } catch {
    alertsToggle.textContent = "Service alerts";
    alertsInfo.hidden = false;
    alertsInfo.textContent = alertSignature
      ? "Update unavailable. Showing the last received notices."
      : "Service alerts are unavailable.";
    alertsCheckedAt = undefined;
  } finally {
    alertsPending = false;
  }
}

function bindRefresh() {
  let press;
  let suppressClick = false;

  function endPress(event) {
    if (event.pointerId !== press?.id) return;
    clearTimeout(press.timer);
    press = undefined;
  }

  refresh.addEventListener("pointerdown", (event) => {
    if (reloading || !event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    refresh.setPointerCapture(event.pointerId);
    press = {
      id: event.pointerId,
      timer: setTimeout(reloadPage, constants.longPressMs),
      x: event.clientX,
      y: event.clientY,
    };
  });
  refresh.addEventListener("pointermove", (event) => {
    if (event.pointerId !== press?.id) return;
    if (
      Math.hypot(event.clientX - press.x, event.clientY - press.y) <=
      constants.dragThresholdPx
    )
      return;
    suppressClick = true;
    endPress(event);
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    refresh.addEventListener(event, endPress);
  }
  refresh.addEventListener("contextmenu", (event) => event.preventDefault());
  refresh.addEventListener("click", (event) => {
    if (reloading || (suppressClick && (event.detail || event.pointerType)))
      return;
    loadDepartures();
    loadAlerts();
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

matchMedia("(prefers-color-scheme: dark)").addEventListener(
  "change",
  resampleStatusBar,
);

async function openStationMap() {
  if (!iosStandalone || reducedMotion.matches) {
    stationMap.open();
    return;
  }

  const root = document.documentElement;
  if (root.hasAttribute("data-map-opening")) return;
  root.setAttribute("data-map-opening", "");
  try {
    // Flush the style change so the tint transition exists before opening the
    // dialog.
    getComputedStyle(statusBarSurface).backgroundColor;
    await Promise.allSettled(
      statusBarSurface.getAnimations().map((animation) => animation.finished),
    );
    if (!document.hidden) stationMap.open();
  } finally {
    root.removeAttribute("data-map-opening");
  }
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
  if (!document.hidden) {
    resampleStatusBar();
    render();
    loadDepartures();
    loadAlerts();
  }
});
// Preserve: For the app when loading, start faded out and only fade in after
// initializing and loading all non-network things like what the previously
// selected station is.
restoreSelection();
bindPageScroll(document.querySelector("main"));
document.documentElement.classList.add("ready");
loadAlerts();
setInterval(loadAlerts, constants.alertsRefreshMs);
loadDepartures();
setInterval(loadDepartures, constants.departuresRefreshMs);
setInterval(() => {
  if (!document.hidden) render();
}, 5000);
