import { constants } from "./constants.js";
import { adjacentStations, stationGroups, stationNames } from "./stations.js";

const primary = document.querySelector("#primary");
const adjacent = document.querySelector("#adjacent");
const clear = document.querySelector("#clear-adjacent");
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

function setSelection(code, nearby = "", save = false) {
  const neighbors = adjacentStations(code);
  primary.value = code;
  adjacent.replaceChildren(
    new Option("None", ""),
    ...neighbors.map((id) => new Option(stationNames[id], id)),
  );
  adjacent.value = neighbors.includes(nearby) ? nearby : "";
  syncAdjacent(save);
}

function syncAdjacent(save) {
  const nearby = adjacent.value;
  clear.hidden = !nearby;
  adjacentBoard.mount.hidden = !nearby;
  if (save) {
    const url = new URL(window.location.href);
    url.searchParams.set("station", primary.value);
    if (nearby) url.searchParams.set("adjacent", nearby);
    else url.searchParams.delete("adjacent");
    window.history.replaceState(null, "", url);
    try {
      localStorage.setItem("path-station-view", primary.value);
      if (nearby) localStorage.setItem("path-adjacent-station", nearby);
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
    // Newport is the default when storage is unavailable.
  }
  setSelection(
    Object.hasOwn(stationNames, savedStation) ? savedStation : "NEW",
    savedAdjacent,
  );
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
  const primaryDelayed = renderBoard(primaryBoard, primary.value, now);
  const adjacentDelayed =
    adjacent.value && renderBoard(adjacentBoard, adjacent.value, now);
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

for (const [group, stations] of stationGroups) {
  const options = document.createElement("optgroup");
  options.label = group;
  options.append(...stations.map(([code, name]) => new Option(name, code)));
  primary.append(options);
}
primary.addEventListener("change", () => setSelection(primary.value, "", true));
adjacent.addEventListener("change", () => syncAdjacent(true));
clear.addEventListener("click", () => {
  adjacent.value = "";
  syncAdjacent(true);
  adjacent.focus();
});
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
restoreSelection();
loadDepartures();
setInterval(loadDepartures, constants.departuresRefreshMs);
setInterval(() => {
  if (!document.hidden) render();
}, 5000);
