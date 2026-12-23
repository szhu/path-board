import { fetchViaProxy } from "../proxy/client.ts";
import { feeds } from "./feeds.ts";

export type Feed = keyof typeof feeds;

const retrievalHeader = "X-Path-Checked-At";
const pendingWrites = new Set<Promise<void>>();

function cacheName() {
  return "path-board:feeds:" + new URL(".", document.baseURI).href;
}

export async function clearFeedCache() {
  await Promise.all(pendingWrites);
  await caches.delete(cacheName());
}

export async function readCachedFeed(feed: Feed) {
  try {
    const response = await caches.match(feeds[feed], {
      cacheName: cacheName(),
    });
    const checkedAt = Number(response?.headers.get(retrievalHeader));
    if (response?.ok && checkedAt > 0 && Number.isFinite(checkedAt))
      return { checkedAt, response };
  } catch {
    // A cache miss or unavailable storage must not prevent a network request.
  }
}

export async function fetchFeed(feed: Feed, signal: AbortSignal) {
  const response = await fetchViaProxy(feeds[feed], {
    headers: {
      Accept: feed === "schedule" ? "application/zip" : "application/json",
    },
    signal,
  });
  if (!response.ok) throw Error("Feed unavailable");
  const receivedAt = Date.now();
  const copy = response.clone();

  async function write(checkedAt: number) {
    try {
      const headers = new Headers(copy.headers);
      headers.set(retrievalHeader, String(checkedAt));
      const cached = new Response(copy.body, {
        headers,
        status: copy.status,
        statusText: copy.statusText,
      });
      await (await caches.open(cacheName())).put(feeds[feed], cached);
    } catch {
      // A failure to persist must not turn a successful request into a failure.
    }
  }

  // Only call this after the query has validated and accepted the response.
  async function save(checkedAt = receivedAt) {
    const pending = write(checkedAt);
    pendingWrites.add(pending);
    try {
      await pending;
    } finally {
      pendingWrites.delete(pending);
    }
  }
  return { receivedAt, response, save };
}
