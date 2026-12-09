import { constants } from "./constants.js";
import { bindPageScroll } from "./page-scroll.js";
import { setupStationMap } from "./station-map.js";
import { adjacentStations, stationNames } from "./stations.js";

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
const refresh = document.querySelector(".refresh");
const clock = document.querySelector("#clock");
const status = document.querySelector("#feed-status");
const ticker = status.parentElement;
const clockFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "America/New_York",
});
const freshnessLimit = 4 * 60_000;
let data;
let failed = false;
let loading = false;
let reloading = false;
let timeOffset = 0;
let primary;
let secondary = "";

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
  };
}

const primaryBoard = setupBoard("primary-board");
const adjacentBoard = setupBoard("adjacent-board");
const stationMap = setupStationMap({
  onDrop(origin, destination) {
    setSelection(origin, destination, true);
  },
  onNeighbor(code) {
    setSelection(primary, secondary === code ? "" : code, true);
  },
  onStation(code) {
    setSelection(code, "", true);
  },
});
mapTrigger.addEventListener("click", stationMap.open);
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
  primary = code;
  secondary = adjacentStations(code).includes(nearby) ? nearby : "";
  primaryName.textContent = stationNames[code];
  primaryBoard.mount.hidden = false;
  adjacentBoard.mount.hidden = !secondary;
  stationMap.update(primary, secondary);
  if (save) {
    const url = new URL(window.location.href);
    url.searchParams.set("station", primary);
    if (secondary) url.searchParams.set("adjacent", secondary);
    else url.searchParams.delete("adjacent");
    window.history.replaceState(null, "", url);
    try {
      localStorage.setItem("path-station-view", primary);
      if (secondary) localStorage.setItem("path-adjacent-station", secondary);
      else localStorage.removeItem("path-adjacent-station");
    } catch {
      // The URL still records the current selection.
    }
  }
  render();
}

function restoreSelection() {
  const params = new URLSearchParams(window.location.search);
  const linked = params.get("station");
  if (Object.hasOwn(stationNames, linked)) {
    setSelection(linked, params.get("adjacent"));
    return;
  }
  let savedStation;
  let savedAdjacent;
  try {
    savedStation = localStorage.getItem("path-station-view");
    savedAdjacent = localStorage.getItem("path-adjacent-station");
  } catch {
    // Start at the station picker when storage is unavailable.
  }
  if (Object.hasOwn(stationNames, savedStation))
    setSelection(savedStation, savedAdjacent);
}

function trainRow(train, minutes) {
  const row = element("li", "train");
  const route = element("span", "route");
  route.setAttribute("aria-hidden", "true");
  if (train.color) route.style.setProperty("--route", train.color);
  const name = element("span", "destination", train.name);
  const eta = element("span", "eta");
  if (minutes) {
    eta.append(
      element("span", "eta-value", String(minutes)),
      element("span", "minutes", "min"),
    );
  } else {
    eta.textContent = "Due";
  }
  row.append(route, name, eta);
  return row;
}

function renderBoard(board, code, now) {
  const station = data?.stations[code];
  const delayed = Boolean(
    station?.updatedAt && now - station.updatedAt > freshnessLimit,
  );
  const trains =
    !station || delayed
      ? []
      : station.departures
          .filter((train) => train.expiresAt >= now)
          .slice(0, 4)
          .map((train) => ({
            minutes: Math.max(0, Math.round((train.arrivesAt - now) / 60_000)),
            train,
          }));
  let notice = "";
  if (!data && !failed) notice = "Connecting to PATH…";
  else if (delayed) notice = "Predictions are out of date.";
  else if (!station || (failed && !trains.length))
    notice = "Live predictions unavailable.";
  else if (!trains.length) notice = "No upcoming trains in the feed.";
  const signature = JSON.stringify([code, trains, notice]);
  if (board.signature !== signature) {
    board.signature = signature;
    board.title.textContent = stationNames[code];
    board.list.setAttribute("aria-label", stationNames[code] + " departures");
    board.list.replaceChildren(
      ...trains.map((row) => trainRow(row.train, row.minutes)),
    );
    board.list.hidden = !trains.length;
    board.empty.hidden = !notice;
    board.empty.textContent = notice;
  }
  return delayed || Boolean(data && !station);
}

function render() {
  if (reloading) return;
  const now = Date.now() + timeOffset;
  const primaryDelayed = primary && renderBoard(primaryBoard, primary, now);
  const adjacentDelayed =
    secondary && renderBoard(adjacentBoard, secondary, now);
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

async function loadDepartures() {
  if (loading || reloading || document.hidden) return;
  loading = true;
  refresh.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/departures", {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Feed unavailable");
    const serverTime = Date.parse(response.headers.get("Date"));
    if (Number.isFinite(serverTime)) timeOffset = serverTime - Date.now();
    data = await response.json();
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
    render();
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

bindRefresh();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    render();
    loadDepartures();
  }
});
// Preserve: For the app when loading, start faded out and only fade in after
// initializing and loading all non-network things like what the previously
// selected station is.
restoreSelection();
bindPageScroll(document.querySelector("main"));
document.documentElement.classList.add("ready");
loadDepartures();
setInterval(loadDepartures, constants.departuresRefreshMs);
setInterval(() => {
  if (!document.hidden) render();
}, 5000);
