import type { AlertEvent } from "../transit/alerts.ts";
import type { DepartureFeed } from "../transit/departures.ts";
import type { Timetable } from "../transit/timetable.ts";
import type { Feed } from "./feed-cache.ts";
import { constants } from "../constants.ts";
import { persistTimeOffset, readTimeOffset } from "./clock.ts";
import { fetchFeed, readCachedFeed } from "./feed-cache.ts";
import { feeds } from "./feeds.ts";
import { beginFeedRequest, departureRefreshDelay } from "./feeds.ts";
import { readAlerts } from "./query-alerts.ts";
import { readDepartures } from "./query-departures.ts";
import { readTimetable } from "./query-timetable.ts";

export interface QueryState {
  alerts: AlertEvent[] | undefined;
  alertsFailed: boolean;
  data: DepartureFeed | undefined;
  failed: boolean;
  now: number;
  refreshing: boolean;
  timetable: Timetable | undefined;
}

export function createQueryClient(options: {
  onPatch: (patch: Partial<QueryState>) => void;
  visible: boolean;
}) {
  const controller = new AbortController();
  const signal = controller.signal;
  let visible = options.visible;
  let scheduleCheckedAt = 0;
  let alertsCheckedAt: number | undefined;
  let departuresTimer: ReturnType<typeof setTimeout> | undefined;
  let alertTimer: ReturnType<typeof setInterval> | undefined;
  let scheduleTimer: ReturnType<typeof setInterval> | undefined;
  let timeOffset = readTimeOffset();
  const refreshed = new Set<Feed>();

  function isDisposed() {
    return signal.aborted;
  }
  function now() {
    return Date.now() + timeOffset;
  }
  function patch(input: Partial<QueryState>) {
    if (!isDisposed()) options.onPatch({ ...input, now: now() });
  }

  // Preserve: Reopening the app should behave like returning to it with the
  // previously loaded data still in memory.
  async function restore<Data>(
    feed: Feed,
    read: (response: Response, checkedAt: number) => Promise<Data>,
    toPatch: (data: Data) => Partial<QueryState>,
  ) {
    try {
      const cached = await readCachedFeed(feed);
      if (!cached || isDisposed() || refreshed.has(feed)) return;
      const data = await read(cached.response, cached.checkedAt);
      if (!refreshed.has(feed)) patch(toPatch(data));
    } catch {
      // Invalid cached data is equivalent to a cache miss.
    }
  }

  function accept(feed: Feed, request: ReturnType<typeof beginFeedRequest>) {
    if (!request.finish(true) || isDisposed()) return false;
    refreshed.add(feed);
    return true;
  }

  function scheduleDepartureRefresh() {
    clearTimeout(departuresTimer);
    if (visible && !isDisposed())
      departuresTimer = setTimeout(
        () => void loadDepartures(),
        departureRefreshDelay(now()),
      );
  }

  async function loadSchedule(kind = "auto") {
    if (
      !visible ||
      isDisposed() ||
      Date.now() - scheduleCheckedAt < constants.scheduleRefreshMs
    )
      return;
    const request = beginFeedRequest(feeds.schedule, kind);
    const requestSignal = AbortSignal.any([request.signal, signal]);
    try {
      const result = await fetchFeed("schedule", requestSignal);
      const timetable = await readTimetable(result.response);
      requestSignal.throwIfAborted();
      if (!accept("schedule", request)) return;
      scheduleCheckedAt = Date.now();
      patch({ timetable });
      await result.save();
    } catch (error) {
      if (request.finish(false) && !isDisposed())
        console.warn(
          "Could not load PATH timetable:",
          error instanceof Error ? error.message : error,
        );
    }
  }

  async function loadDepartures(kind = "auto") {
    if (!visible || isDisposed()) return;
    const request = beginFeedRequest(feeds.departures, kind);
    const requestSignal = AbortSignal.any([request.signal, signal]);
    scheduleDepartureRefresh();
    patch({ refreshing: true });
    try {
      const result = await fetchFeed("departures", requestSignal);
      const serverTime = Date.parse(result.response.headers.get("Date") ?? "");
      const offset = Number.isFinite(serverTime)
        ? serverTime - result.receivedAt
        : timeOffset;
      const data = await readDepartures(
        result.response,
        result.receivedAt + offset,
      );
      requestSignal.throwIfAborted();
      if (!accept("departures", request)) return;
      timeOffset = offset;
      persistTimeOffset(offset);
      // Preserve: Display the time departures were last retrieved, rather than
      // the current time.
      scheduleDepartureRefresh();
      patch({ data, failed: false, refreshing: false });
      await result.save(data.checkedAt);
    } catch {
      // Publish a failure only if neither request succeeded or is still
      // pending.
      if (request.finish(false) && !isDisposed()) {
        scheduleDepartureRefresh();
        patch({ failed: true, refreshing: false });
      }
    }
  }

  async function loadAlerts(kind = "auto") {
    if (!visible || isDisposed()) return;
    const request = beginFeedRequest(feeds.alerts, kind);
    const requestSignal = AbortSignal.any([request.signal, signal]);
    try {
      const result = await fetchFeed("alerts", requestSignal);
      const alerts = await readAlerts(result.response);
      requestSignal.throwIfAborted();
      if (!accept("alerts", request)) return;
      alertsCheckedAt = Date.now();
      patch({ alerts, alertsFailed: false });
      await result.save();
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

  function refresh() {
    void loadDepartures("manual");
    void loadAlerts("manual");
    void loadSchedule("manual");
  }

  return {
    dispose() {
      controller.abort();
      clearTimeout(departuresTimer);
      clearInterval(alertTimer);
      clearInterval(scheduleTimer);
    },
    now,
    refresh,
    refreshAlertsIfNeeded,
    setVisible(next: boolean) {
      visible = next;
      if (!visible) clearTimeout(departuresTimer);
      else {
        patch({});
        void loadDepartures();
        void loadAlerts();
        void loadSchedule();
      }
    },
    start() {
      const initialRequests = [
        restore("alerts", readAlerts, (alerts) => ({ alerts })),
        restore("departures", readDepartures, (data) => ({ data })),
        restore("schedule", readTimetable, (timetable) => ({ timetable })),
        loadAlerts(),
        loadDepartures(),
        loadSchedule(),
      ];
      alertTimer = setInterval(
        () => void loadAlerts(),
        constants.alertsRefreshMs,
      );
      scheduleTimer = setInterval(
        () => void loadSchedule(),
        constants.scheduleCheckMs,
      );
      return initialRequests;
    },
  };
}
