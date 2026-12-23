import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { proxyUrl } from "../src/proxy/client.ts";
import { feeds } from "../src/queries/feeds.ts";

const initialTime = new Date("2026-12-12T04:55:00Z");
const schedule = await readFile("test/fixtures/timetable.zip");
const contentTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

for (const base of ["/", "/path-board/"]) {
  test("offline cold launch and reconnection at " + base, async (t) => {
    let serverTime = +initialTime + 20_000;
    let revision = 1;
    let invalid = false;
    const server = createServer(async (request, response) => {
      const url = new URL(request.url, "http://localhost");
      const proxy = (feed) => proxyUrl(feeds[feed], { mode: "same-origin" });
      const headers = {
        "Cache-Control": "no-store",
        "Date": new Date(serverTime).toUTCString(),
      };
      const json = (body) => {
        response.writeHead(200, {
          ...headers,
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify(body));
      };
      if (url.pathname + url.search === proxy("departures")) {
        if (invalid) return json({ invalid: true });
        return json({
          results: [
            {
              consideredStation: "CHR",
              destinations: [
                {
                  messages: [
                    {
                      headSign: "33rd Street",
                      lastUpdated: new Date(serverTime).toISOString(),
                      lineColor: "FF9900",
                      secondsToArrival: 120,
                      target: "33S",
                    },
                  ],
                },
              ],
            },
          ],
        });
      }
      if (url.pathname + url.search === proxy("alerts"))
        return json([
          {
            ebid: "offline",
            messageid: "1",
            sentdate2: "/Date(1797050000000)/",
            SentMessage: "Christopher Street station notice.",
            state: "Open",
          },
        ]);
      if (url.pathname + url.search === proxy("schedule")) {
        response.writeHead(200, {
          ...headers,
          "Content-Type": "application/zip",
        });
        return response.end(schedule);
      }
      if (!url.pathname.startsWith(base)) {
        response.writeHead(404);
        return response.end();
      }
      const name = url.pathname.slice(base.length) || "index.html";
      try {
        let body = await readFile(join("dist/client", name));
        if (name === "sw.js")
          body = Buffer.from(
            body
              .toString()
              .replace(
                /const releasedAt = \d+/,
                "const releasedAt = " + (+initialTime + revision),
              ),
          );
        if (name === "index.html")
          body = Buffer.from(
            body
              .toString()
              .replace("<html", '<html data-test-revision="' + revision + '"'),
          );
        response.writeHead(200, {
          ...headers,
          "Content-Type": contentTypes[extname(name)],
        });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end();
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const origin = "http://127.0.0.1:" + server.address().port;
    const url = origin + base + "?station=CHR";
    const profile = await mkdtemp(join(tmpdir(), "path-board-offline-"));
    function launch() {
      return chromium.launchPersistentContext(profile, {
        executablePath: process.env.CHROMIUM_PATH || undefined,
        reducedMotion: "reduce",
        viewport: { height: 844, width: 390 },
      });
    }
    let context = await launch();
    t.after(async () => {
      await context.close();
      await rm(profile, { force: true, recursive: true });
    });
    async function openPage(now) {
      const page = await context.newPage();
      await page.clock.setFixedTime(now);
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.locator("html.ready").waitFor();
      return page;
    }
    const feedCache = "path-board:feeds:" + origin + base;
    let page = await openPage(initialTime);
    await page.waitForFunction(
      () => globalThis.navigator.serviceWorker.controller !== null,
    );
    await page.waitForFunction(
      async (name) =>
        (await (await globalThis.caches.open(name)).keys()).length === 3,
      feedCache,
    );
    await page.locator(".train .scheduled-icon").waitFor();
    assert.equal(await page.locator("#feed-status").textContent(), "Live");
    assert.equal(
      await page
        .locator(".train[data-row-key] .destination[data-target='33S']")
        .count(),
      1,
    );
    assert.equal(
      await page.evaluate(() =>
        globalThis.window.pathStorage.getItem("path-time-offset"),
      ),
      "20000",
    );

    // A malformed successful HTTP response must not poison the last valid
    // cache.
    invalid = true;
    await page.locator(".refresh").evaluate((button) => button.click());
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector("#feed-status").textContent ===
        "Couldn’t refresh",
    );
    const cached = await page.evaluate(
      async (options) =>
        (
          await (await globalThis.caches.open(options.name)).match(options.url)
        ).json(),
      { name: feedCache, url: feeds.departures },
    );
    assert.ok(cached.results);
    invalid = false;

    await context.close();
    context = await launch();
    await context.setOffline(true);
    page = await openPage(+initialTime + 60_000);
    assert.equal(new URL(page.url()).searchParams.get("station"), "CHR");
    await page.locator(".train .scheduled-icon").waitFor();
    const live = page
      .locator(".train")
      .filter({ has: page.locator(".destination[data-target='33S']") });
    assert.match(await live.locator(".eta").textContent(), /1min/);
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector("#feed-status").textContent ===
        "Couldn’t refresh",
    );
    await page.locator("#alerts-toggle").click();
    assert.match(
      await page.locator("#alerts-panel").textContent(),
      /Christopher Street station notice/,
    );

    // The same expiration and schedule supplementation apply after an offline
    // restart.
    await page.close();
    page = await openPage(+initialTime + 8 * 60_000);
    await page.locator(".train .scheduled-icon").waitFor();
    assert.equal(
      await page.locator(".destination[data-target='33S']").count(),
      0,
    );
    assert.equal(
      await page.locator(".destination[data-target='HOB']").count(),
      1,
    );

    // Reconnection replaces the old feed rather than treating it as live.
    serverTime = +initialTime + 8 * 60_000 + 20_000;
    await context.setOffline(false);
    await page.locator(".refresh").evaluate((button) => button.click());
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector("#feed-status").textContent ===
        "Live",
    );
    await page.locator(".destination[data-target='33S']").waitFor();
    assert.match(await page.locator("#clock").textContent(), /12:03:20 AM ET/);

    // Updating the shell must preserve the feeds and other apps' caches.
    await page.evaluate(() => globalThis.caches.open("unrelated-app"));
    revision = 2;
    const updating = context.waitForEvent("serviceworker");
    await page.evaluate(async () =>
      (await globalThis.navigator.serviceWorker.ready).update(),
    );
    await page.waitForFunction(
      async () => !!(await globalThis.navigator.serviceWorker.ready).waiting,
    );
    assert.equal(
      await page.locator("html").getAttribute("data-test-revision"),
      "1",
    );
    const updated = await updating;
    await page.close();
    // The browser activates a waiting worker only after its last client closes.
    await updated.evaluate(async (releasedAt) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const prefix = "path-board:app:" + globalThis.registration.scope + ":";
        const names = (await globalThis.caches.keys()).filter((name) =>
          name.startsWith(prefix),
        );
        if (
          names.length === 1 &&
          names[0] === prefix + releasedAt &&
          globalThis.registration.active?.state === "activated"
        )
          return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw Error("Updated worker did not activate");
    }, +initialTime + revision);
    page = await openPage(+initialTime + 8 * 60_000);
    assert.equal(
      await page.locator("html").getAttribute("data-test-revision"),
      "2",
    );
    const names = await page.evaluate(() => globalThis.caches.keys());
    assert(names.includes(feedCache));
    assert(names.includes("unrelated-app"));
    assert.equal(
      names.filter((name) =>
        name.startsWith("path-board:app:" + origin + base + ":"),
      ).length,
      1,
    );

    // Reset deletes the app and feed caches before a fresh navigation, but
    // retains route preferences and theme. The next invalid response cannot
    // resurrect cached departures or the previous clock calibration.
    const obsoleteCache = "path-board:app:" + origin + base + ":obsolete";
    await page.evaluate(async (name) => {
      await globalThis.caches.open(name);
      const storage = globalThis.window.pathStorage;
      storage.setItem("path-station-view", "CHR");
      storage.setItem("path-to-path", "HOB");
      storage.setItem("path-theme", "dark");
      storage.setItem("path-time-offset", "12345");
      storage.setItem("path-disposable", "reset me");
      globalThis.localStorage.setItem("unrelated-preference", "keep");
    }, obsoleteCache);
    invalid = true;
    const button = await page.locator(".refresh").boundingBox();
    await page.mouse.move(
      button.x + button.width / 2,
      button.y + button.height / 2,
    );
    const navigation = page.waitForEvent("framenavigated");
    await page.mouse.down();
    await navigation;
    await page.mouse.up();
    await page.locator("html.ready").waitFor();
    await page.waitForFunction(
      () =>
        globalThis.document.querySelector("#feed-status").textContent ===
        "Couldn’t refresh",
    );
    assert.equal(
      await page.locator(".destination[data-target='33S']").count(),
      0,
    );
    const remaining = await page.evaluate(
      async (options) => {
        const storage = globalThis.window.pathStorage;
        const names = await globalThis.caches.keys();
        const feed = await globalThis.caches.open(options.feedCache);
        return {
          disposable: storage.getItem("path-disposable"),
          from: storage.getItem("path-station-view"),
          names,
          offset: storage.getItem("path-time-offset"),
          oldFeed: Boolean(await feed.match(options.departureUrl)),
          other: globalThis.localStorage.getItem("unrelated-preference"),
          theme: storage.getItem("path-theme"),
          to: storage.getItem("path-to-path"),
        };
      },
      { departureUrl: feeds.departures, feedCache },
    );
    assert.equal(remaining.disposable, null);
    assert.equal(remaining.offset, null);
    assert.equal(remaining.oldFeed, false);
    assert.equal(remaining.from, "CHR");
    assert.equal(remaining.to, "HOB");
    assert.equal(remaining.theme, "dark");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.equal(remaining.other, "keep");
    assert(!remaining.names.includes(obsoleteCache));
    assert(remaining.names.includes("unrelated-app"));
  });
}
