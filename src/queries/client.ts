import type { AlertEvent } from "../transit/alerts.ts";
import type { DepartureFeed } from "../transit/departures.ts";
import type { Timetable } from "../transit/timetable.ts";
import { constants } from "../constants.ts";
import { feeds } from "./feeds.ts";
import { beginFeedRequest, departureRefreshDelay } from "./feeds.ts";
import { queryAlerts } from "./query-alerts.ts";
import { queryDepartures } from "./query-departures.ts";
import { queryTimetable } from "./query-timetable.ts";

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
  let timeOffset = 0;

  function isDisposed() {
    return signal.aborted;
  }
  function now() {
    return Date.now() + timeOffset;
  }
  function patch(input: Partial<QueryState>) {
    if (!isDisposed()) options.onPatch({ ...input, now: now() });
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
      const timetable = await queryTimetable(requestSignal);
      requestSignal.throwIfAborted();
      if (!request.finish(true) || isDisposed()) return;
      scheduleCheckedAt = Date.now();
      patch({ timetable });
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
    let next: DepartureFeed | undefined;
    let success = false;
    try {
      const result = await queryDepartures(requestSignal, timeOffset);
      requestSignal.throwIfAborted();
      next = result.data;
      timeOffset = result.offset;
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
    if (!visible || isDisposed()) return;
    const request = beginFeedRequest(feeds.alerts, kind);
    const requestSignal = AbortSignal.any([request.signal, signal]);
    try {
      const alerts = await queryAlerts(requestSignal);
      requestSignal.throwIfAborted();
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
      const initialRequests = [loadAlerts(), loadDepartures(), loadSchedule()];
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
