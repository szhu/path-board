import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { proxyRewrites, proxyUrl } from "../src/proxy/client.ts";
import { feeds } from "../src/queries/feeds.ts";
import {
  beginFeedRequest,
  departureRefreshDelay,
  waitForInitialData,
} from "../src/queries/feeds.ts";

function sameOrigin(url) {
  const { protocol, host, pathname, search } = new URL(url);
  return "/proxy/" + protocol.slice(0, -1) + "/" + host + pathname + search;
}

// Preserve: If it is deployed as is to the right host, it just works and uses
// cors.dev otherwise.
test("auto chooses a local proxy on supported hosts and cors.dev elsewhere", () => {
  for (const target of Object.values(feeds)) {
    for (const host of [
      "path.example.chatgpt.site",
      "path.vercel.app",
      "localhost",
      "127.0.0.1",
    ]) {
      assert.equal(
        proxyUrl(target, { mode: "auto" }, host),
        sameOrigin(target),
      );
    }
    for (const host of [
      "szhu.github.io",
      "example.com",
      "vercel.app.example.com",
    ]) {
      const url = new URL(proxyUrl(target, { mode: "auto" }, host));
      assert.equal(url.origin, "https://proxy.cors.dev");
      assert.equal(url.searchParams.get("url"), target);
    }
  }
});

test("explicit modes override host detection and preserve the original URL", () => {
  for (const target of Object.values(feeds)) {
    assert.equal(proxyUrl(target, { mode: "direct" }, "x.vercel.app"), target);
    assert.equal(
      proxyUrl(target, { mode: "same-origin" }, "example.com"),
      sameOrigin(target),
    );
    assert.equal(
      new URL(
        proxyUrl(target, { mode: "cors.dev" }, "x.vercel.app"),
      ).searchParams.get("url"),
      target,
    );
    const url = proxyUrl(target, {
      mode: "custom",
      template: "https://relay.example/?target={url}",
    });
    assert.equal(new URL(url).searchParams.get("target"), target);
  }
  assert.equal(
    proxyUrl("https://example.com/path", { mode: "same-origin" }),
    "/proxy/https/example.com/path",
  );
  assert.throws(
    () => proxyUrl("ftp://example.com/path", { mode: "same-origin" }),
    /Expected an HTTP/,
  );
});

test("Vercel rewrites mirror the allowlisted PATH paths with no custom query defaults", async () => {
  const { rewrites } = JSON.parse(
    await readFile(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(
    Object.fromEntries(
      rewrites.map((rewrite) => [rewrite.source, rewrite.destination]),
    ),
    proxyRewrites(Object.values(feeds)),
  );
});

test("the URL resolver preserves arbitrary query parameters on allowed paths", () => {
  const url = feeds.alerts + "&hours=8";
  assert.equal(
    proxyUrl(url, { mode: "same-origin" }),
    "/proxy/https/www.panynj.gov/bin/portauthority/alerts?agency=PATH&hours=8",
  );
});

// Preserve: Do every 20s on the :20 so that it is easier for the user to know
// when the next refresh would come by looking at the clock.
test("automatic departure refreshes align to :00, :20 and :40", () => {
  const now = 60_000;
  assert.equal(departureRefreshDelay(now), 20_000);
  assert.equal(departureRefreshDelay(now + 12_000), 8000);
  assert.equal(departureRefreshDelay(now + 19_999), 1);
  assert.equal(departureRefreshDelay(now + 20_000), 20_000);
  assert.equal(departureRefreshDelay(now + 22_000), 18_000);
  assert.equal(departureRefreshDelay(now + 41_000), 19_000);
});

// Preserve: If a manual fetch is in progress, an auto fetch for that request
// should not cancel it. Manual fetches should only be canceled once a later
// manual fetch is requested or any fetch for that request succeeds.
test("new requests cancel the previous request of the same kind and feed", () => {
  const manual = beginFeedRequest(feeds.departures, "manual");
  const auto = beginFeedRequest(feeds.departures);
  const alerts = beginFeedRequest(feeds.alerts);
  const nextAuto = beginFeedRequest(feeds.departures);
  assert.equal(manual.signal.aborted, false);
  assert.equal(auto.signal.aborted, true);
  assert.equal(nextAuto.signal.aborted, false);
  assert.equal(alerts.signal.aborted, false);
  assert.equal(auto.finish(false), false);
  const nextManual = beginFeedRequest(feeds.departures, "manual");
  assert.equal(manual.signal.aborted, true);
  assert.equal(nextAuto.signal.aborted, false);
  assert.equal(nextManual.signal.aborted, false);
});

test("first successful request wins and cancels the other slot", () => {
  for (const kind of ["auto", "manual"]) {
    const winner = beginFeedRequest(feeds.schedule, kind);
    const loser = beginFeedRequest(
      feeds.schedule,
      kind === "auto" ? "manual" : "auto",
    );
    assert.equal(winner.finish(true), true);
    assert.equal(loser.signal.aborted, true);
    assert.equal(loser.finish(true), false);
  }
});

test("one failure does not publish an error while the other request remains pending", () => {
  const manual = beginFeedRequest(feeds.departures, "manual");
  const auto = beginFeedRequest(feeds.departures);
  assert.equal(auto.finish(false), false);
  assert.equal(manual.signal.aborted, false);
  assert.equal(manual.finish(true), true);
  const second = beginFeedRequest(feeds.departures, "manual");
  const secondAuto = beginFeedRequest(feeds.departures);
  assert.equal(second.finish(false), false);
  assert.equal(secondAuto.finish(false), true);
});

test("initial reveal waits for all initial requests only while they are fast", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let resolveLast;
  const last = new Promise((resolve) => {
    resolveLast = resolve;
  });
  let revealed = false;
  const ready = waitForInitialData([
    Promise.resolve(),
    Promise.reject(Error("offline")),
    last,
  ]).then(() => {
    revealed = true;
  });
  t.mock.timers.tick(200);
  assert.equal(revealed, false);
  resolveLast();
  await ready;
  assert.equal(revealed, true);
});

test("slow requests do not postpone the initial reveal beyond 500 ms", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let resolveSlow;
  let loaded = false;
  const slow = new Promise((resolve) => {
    resolveSlow = resolve;
  }).then(() => {
    loaded = true;
  });
  let revealed = false;
  const ready = waitForInitialData([slow]).then(() => {
    revealed = true;
  });
  t.mock.timers.tick(499);
  assert.equal(revealed, false);
  t.mock.timers.tick(1);
  await ready;
  assert.equal(revealed, true);
  assert.equal(loaded, false);
  resolveSlow();
  await slow;
  assert.equal(loaded, true);
});
