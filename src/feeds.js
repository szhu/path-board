import { constants } from "./constants.js";

export const feeds = {
  alerts: "https://www.panynj.gov/bin/portauthority/alerts?agency=PATH",
  departures: "https://www.panynj.gov/bin/portauthority/ridepath.json",
  schedule: "https://www.panynj.gov/content/dam/path/gtfs/PATH_GTFS.zip",
};

export function departureRefreshDelay(now) {
  return constants.departuresRefreshMs - (now % constants.departuresRefreshMs);
}

const requests = new Map();

export function beginFeedRequest(url, kind = "auto") {
  if (!requests.has(url)) requests.set(url, new Map());
  const slots = requests.get(url);
  slots.get(kind)?.abort();
  const controller = new AbortController();
  slots.set(kind, controller);
  return {
    // Only a successful request or the last failed request publishes its
    // outcome.
    finish(success) {
      if (slots.get(kind) !== controller) return false;
      slots.delete(kind);
      if (success) {
        for (const pending of slots.values()) pending.abort();
        slots.clear();
      }
      return slots.size === 0;
    },

    signal: controller.signal,
  };
}

export async function waitForInitialData(requests) {
  let timer;
  try {
    await Promise.race([
      Promise.allSettled(requests),
      new Promise((resolve) => {
        timer = setTimeout(resolve, constants.initialDataWaitMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
