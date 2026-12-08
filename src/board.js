import { constants } from "./constants.js";

const boards = document.querySelector("#boards");
const stations = [...boards.querySelectorAll("[data-station]")];
const buttons = [...document.querySelectorAll("[data-view]")];
const refresh = document.querySelector(".refresh");
const clock = document.querySelector("#clock");
const status = document.querySelector("#status");
const statusText = document.querySelector("#status-text");
const timeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
});
const digits = [
  "111101101101111",
  "010110010010111",
  "111001111100111",
  "111001111001111",
  "101101111001001",
  "111100111001111",
  "111100111101111",
  "111001001001001",
  "111101111101111",
  "111101111001111",
];
const shortNames = { "33S": "33rd Street", "WTC": "World Trade Center" };
const freshnessLimit = 4 * 60_000;
let data;
let failed = false;
let loading = false;
let reloading = false;
let timeOffset = 0;

function initialView() {
  const linkedView = new URLSearchParams(window.location.search).get("station");
  if (buttons.some((button) => button.dataset.view === linkedView))
    return linkedView;
  try {
    return localStorage.getItem("path-station-view");
  } catch {
    return "both";
  }
}

function selectView(view, save = false) {
  if (!buttons.some((button) => button.dataset.view === view)) view = "both";
  boards.dataset.view = view;
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  for (const station of stations)
    station.hidden = view !== "both" && view !== station.dataset.station;
  if (save) {
    const url = new URL(window.location.href);
    url.searchParams.set("station", view);
    window.history.replaceState(null, "", url);
    try {
      localStorage.setItem("path-station-view", view);
    } catch {
      // The selected view is still available from the URL.
    }
  }
  render();
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function trainRow(train, minutes) {
  const row = element("li", "train");
  const route = element("span", "route");
  route.setAttribute("aria-hidden", "true");
  if (train.color) route.style.setProperty("--route", train.color);
  const name = element(
    "span",
    "destination",
    shortNames[train.target] && !/via/i.test(train.name)
      ? shortNames[train.target]
      : train.name,
  );
  const eta = element("span", minutes ? "eta" : "eta due");
  eta.append(
    element(
      "span",
      "readable",
      minutes ? minutes + (minutes === 1 ? " minute" : " minutes") : "Due",
    ),
  );

  const visual = element("span", "eta");
  visual.setAttribute("aria-hidden", "true");
  if (minutes) {
    const number = element("span", "digits");
    for (const value of String(minutes)) {
      const digit = element("span", "digit");
      for (const bit of digits[Number(value)])
        digit.append(element("span", bit === "1" ? "pixel on" : "pixel"));
      number.append(digit);
    }
    visual.append(number, element("span", "minutes", "MIN"));
  } else {
    visual.textContent = "DUE";
  }
  eta.append(visual);
  row.append(route, name, eta);
  return row;
}

function render() {
  if (reloading) return;
  const now = Date.now() + timeOffset;
  const time = timeFormat.format(now);
  if (clock.textContent !== time) clock.textContent = time;
  const states = [];

  for (const board of stations.filter((station) => !station.hidden)) {
    const station = data?.stations[board.dataset.station];
    const delayed = Boolean(
      station?.updatedAt && now - station.updatedAt > freshnessLimit,
    );
    const trains =
      !station || delayed
        ? []
        : station.departures
            .filter((train) => train.expiresAt >= now)
            .slice(0, boards.dataset.view === "both" ? 4 : 8)
            .map((train) => ({
              minutes: Math.max(
                0,
                Math.round((train.arrivesAt - now) / 60_000),
              ),
              train,
            }));
    let notice = "";
    if (!data && !failed) notice = "Connecting to PATH…";
    else if (delayed) notice = "Live predictions are out of date.";
    else if (!station || (failed && !trains.length))
      notice = "Live predictions unavailable.";
    else if (!trains.length) notice = "No upcoming trains in the live feed.";
    states.push(delayed || (data && !station) ? "warning" : "live");
    const signature = JSON.stringify([trains, notice]);
    if (board.dataset.render === signature) continue;
    board.dataset.render = signature;
    const list = board.querySelector(".departures");
    list.replaceChildren(
      ...trains.map((row) => trainRow(row.train, row.minutes)),
    );
    const empty = board.querySelector(".empty");
    empty.hidden = !notice;
    empty.textContent = notice;
  }

  const warning = failed || states.includes("warning");
  const state = warning ? "warning" : data ? "live" : "loading";
  const label = failed
    ? "Feed unavailable"
    : warning
      ? "Feed delayed"
      : data
        ? "Live • Port Authority"
        : "Connecting";
  status.dataset.state = state;
  if (statusText.textContent !== label) statusText.textContent = label;
  status.title = data
    ? "Last checked " + timeFormat.format(data.checkedAt) + " ET"
    : "";
}

async function loadDepartures() {
  if (loading || reloading || document.hidden) return;
  loading = true;
  refresh.setAttribute("aria-busy", "true");
  boards.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/departures", {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Feed unavailable");
    const serverTime = Date.parse(response.headers.get("Date"));
    if (Number.isFinite(serverTime)) timeOffset = serverTime - Date.now();
    data = await response.json();
    failed = false;
  } catch {
    failed = true;
  } finally {
    loading = false;
    if (!reloading) refresh.removeAttribute("aria-busy");
    boards.removeAttribute("aria-busy");
    render();
  }
}

for (const button of buttons)
  button.addEventListener("click", () => selectView(button.dataset.view, true));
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
async function reloadPage() {
  reloading = true;
  refresh.setAttribute("aria-busy", "true");
  statusText.textContent = "Reloading page";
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
selectView(initialView());
loadDepartures();
setInterval(loadDepartures, constants.departuresRefreshMs);
setInterval(() => {
  if (!document.hidden) render();
}, 5000);
