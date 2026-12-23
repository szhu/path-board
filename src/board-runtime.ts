import type { AppInput } from "./app-model.ts";
import type { DepartureFeed } from "./departure-types.ts";
import { groupAlerts } from "./alerts.ts";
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
import { prepareTimetable, unzipTimetable } from "./schedule.ts";

export function setupBoardRuntime(options: {
  main: HTMLElement;
  onPatch: (patch: Partial<AppInput>) => void;
  onVisibility: (visible: boolean) => void;
  statusBarSurface: HTMLElement;
}) {
  const controller = new AbortController();
  const signal = controller.signal;
  const requestLifetime = new AbortController();
  const listener = { signal };
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let scheduleCheckedAt = 0;
  let alertsCheckedAt: number | undefined;
  let departuresTimer: ReturnType<typeof setTimeout> | undefined;
  let boardTransition: ViewTransition | undefined;
  let timeOffset = 0;
  let reloading = false;

  function isDisposed() {
    return signal.aborted;
  }
  function now() {
    return Date.now() + timeOffset;
  }
  function patch(input: Partial<AppInput>) {
    if (!reloading && !isDisposed()) options.onPatch({ ...input, now: now() });
  }

  function animateBoardChange(update: () => void, animate: boolean) {
    if (
      Reflect.has(document, "startViewTransition") &&
      !reducedMotion.matches &&
      animate
    ) {
      const transition = document.startViewTransition(update);
      boardTransition = transition;
      function clear() {
        if (boardTransition === transition) boardTransition = undefined;
      }
      void transition.finished.then(clear, clear);
    } else update();
  }

  function scheduleDepartureRefresh() {
    clearTimeout(departuresTimer);
    if (!document.hidden && !reloading && !isDisposed())
      departuresTimer = setTimeout(
        () => void loadDepartures(),
        departureRefreshDelay(now()),
      );
  }

  async function loadSchedule(kind = "auto") {
    if (
      document.hidden ||
      reloading ||
      isDisposed() ||
      Date.now() - scheduleCheckedAt < constants.scheduleRefreshMs
    )
      return;
    const request = beginFeedRequest(feeds.schedule, kind);
    const requestSignal = AbortSignal.any([
      request.signal,
      signal,
      requestLifetime.signal,
    ]);
    try {
      const response = await fetchViaProxy(feeds.schedule, {
        headers: { Accept: "application/zip" },
        signal: requestSignal,
      });
      if (!response.ok) throw Error("Timetable unavailable");
      const tables = await unzipTimetable(await response.arrayBuffer());
      requestSignal.throwIfAborted();
      const timetable = prepareTimetable(tables);
      if (!request.finish(true) || isDisposed()) return;
      scheduleCheckedAt = Date.now();
      patch({ timetable });
    } catch (error) {
      if (
        request.finish(false) &&
        !isDisposed() &&
        !requestLifetime.signal.aborted
      )
        console.warn(
          "Could not load PATH timetable:",
          error instanceof Error ? error.message : error,
        );
    }
  }

  async function loadDepartures(kind = "auto") {
    if (document.hidden || reloading || isDisposed()) return;
    const request = beginFeedRequest(feeds.departures, kind);
    const requestSignal = AbortSignal.any([
      request.signal,
      signal,
      requestLifetime.signal,
    ]);
    scheduleDepartureRefresh();
    patch({ refreshing: true });
    let next: DepartureFeed | undefined;
    let success = false;
    try {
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
        : timeOffset;
      next = parseDepartures(feed, Date.now() + offset);
      timeOffset = offset;
      // Preserve: Display the time departures were last retrieved, rather than
      // the current time.
      success = true;
    } catch {
      // Publish a failure only if neither request succeeded or is still
      // pending.
    } finally {
      if (request.finish(success) && !isDisposed()) {
        scheduleDepartureRefresh();
        patch({
          ...(next ? { data: next } : {}),
          failed: !success,
          refreshing: false,
        });
      }
    }
  }

  async function loadAlerts(kind = "auto") {
    if (document.hidden || reloading || isDisposed()) return;
    const request = beginFeedRequest(feeds.alerts, kind);
    const requestSignal = AbortSignal.any([
      request.signal,
      signal,
      requestLifetime.signal,
    ]);
    try {
      const response = await fetchViaProxy(feeds.alerts, {
        headers: { Accept: "application/json" },
        signal: requestSignal,
      });
      if (!response.ok) throw Error("Alerts unavailable");
      // Preserve: As for filtering, I just want to display what they display on
      // the website.
      const rows = await response.json();
      requestSignal.throwIfAborted();
      const alerts = groupAlerts(rows);
      if (!request.finish(true) || isDisposed()) return;
      alertsCheckedAt = Date.now();
      patch({ alerts, alertsFailed: false });
    } catch {
      if (!request.finish(false) || isDisposed()) return;
      alertsCheckedAt = undefined;
      patch({ alertsFailed: true });
    }
  }

  function refreshAlertsIfNeeded() {
    if (
      alertsCheckedAt === undefined ||
      Date.now() - alertsCheckedAt >= constants.alertsRefreshMs
    )
      void loadAlerts("manual");
  }

  // Preserve: If I press and hold the refresh icon, reload the whole page. Fade
  // the page out while doing so, otherwise there is no feedback in PWA mode
  // that a refresh is happening.
  //
  // Preserve: Don’t change the status label to say Reloading page. These things
  // cause layout shift that we need to re-audit.
  async function reloadPage() {
    if (reloading || isDisposed()) return;
    patch({ reloading: true });
    reloading = true;
    requestLifetime.abort();
    clearTimeout(departuresTimer);
    const animation = options.main.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reducedMotion.matches ? 0 : constants.pageFadeMs,
      easing: "ease-out",
      fill: "forwards",
    });
    await animation.finished;
    await new Promise<number>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    if (!isDisposed()) window.location.reload();
  }

  function refresh() {
    void loadDepartures("manual");
    void loadAlerts("manual");
    void loadSchedule("manual");
  }

  const iosStandalone =
    navigator.standalone === true ||
    (matchMedia("(display-mode: standalone)").matches &&
      CSS.supports("-webkit-touch-callout", "none"));
  document.documentElement.toggleAttribute(
    "data-ios-standalone",
    iosStandalone,
  );
  let statusBarFrame = 0;
  // Preserve: The status bar fade is mostly an iOS quirk, but do something on
  // window refocus that attempts to clear it.
  function resampleStatusBar() {
    if (document.hidden || !iosStandalone) return;
    cancelAnimationFrame(statusBarFrame);
    statusBarFrame = requestAnimationFrame(() =>
      options.statusBarSurface.toggleAttribute("data-resample"),
    );
  }
  document.addEventListener("themechange", resampleStatusBar, listener);
  window.addEventListener("focus", resampleStatusBar, listener);
  window.addEventListener("pageshow", resampleStatusBar, listener);
  document.addEventListener(
    "pointerdown",
    (event) =>
      document.documentElement.toggleAttribute(
        "data-touch",
        event.pointerType === "touch",
      ),
    { capture: true, signal },
  );
  document.addEventListener(
    "keydown",
    () => document.documentElement.removeAttribute("data-touch"),
    { capture: true, signal },
  );

  document.addEventListener(
    "visibilitychange",
    () => {
      options.onVisibility(!document.hidden);
      if (document.hidden) {
        clearTimeout(departuresTimer);
      } else {
        resampleStatusBar();
        patch({});
        void loadDepartures();
        void loadAlerts();
        void loadSchedule();
      }
    },
    listener,
  );

  const unbindPageScroll = bindPageScroll(options.main, window, signal);
  // Preserve: For the app when loading, start faded out and only fade in after
  // initializing and loading all non-network things like what the previously
  // selected station is.
  const initialRequests = [loadAlerts(), loadDepartures(), loadSchedule()];
  const alertTimer = setInterval(
    () => void loadAlerts(),
    constants.alertsRefreshMs,
  );
  const scheduleTimer = setInterval(
    () => void loadSchedule(),
    constants.scheduleCheckMs,
  );
  // Preserve: Wait up to 0.5s for the data to load before fading in the app.
  void waitForInitialData(initialRequests).then(() => {
    if (!isDisposed() && !reloading)
      document.documentElement.classList.add("ready");
  });
  return {
    animateBoardChange,
    canAnimate: () => !reducedMotion.matches && !boardTransition && !reloading,
    dispose() {
      controller.abort();
      clearTimeout(departuresTimer);
      clearInterval(alertTimer);
      clearInterval(scheduleTimer);
      cancelAnimationFrame(statusBarFrame);
      boardTransition?.skipTransition();
      unbindPageScroll();
    },
    isReloading: () => reloading,
    now,
    refresh,
    refreshAlertsIfNeeded,
    reloadPage,
    skipBoardTransition() {
      boardTransition?.skipTransition();
    },
  };
}
