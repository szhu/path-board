import { constants } from "../constants.ts";
import { required } from "../extends/typescript.ts";

export const feeds = {
  alerts: "https://www.panynj.gov/bin/portauthority/alerts?agency=PATH",
  departures: "https://www.panynj.gov/bin/portauthority/ridepath.json",
  schedule: "https://www.panynj.gov/content/dam/path/gtfs/PATH_GTFS.zip",
};

export function departureRefreshDelay(now: number) {
  return constants.departuresRefreshMs - (now % constants.departuresRefreshMs);
}

const requests = new Map<string, Map<string, AbortController>>();

export function beginFeedRequest(url: string, kind = "auto") {
  if (!requests.has(url)) requests.set(url, new Map());
  const slots = required(requests.get(url));
  slots.get(kind)?.abort();
  const controller = new AbortController();
  slots.set(kind, controller);
  return {
    // Only a successful request or the last failed request publishes its
    // outcome.
    finish(success: boolean) {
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

export async function waitForInitialData(requests: Promise<unknown>[]) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(requests),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, constants.initialDataWaitMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
