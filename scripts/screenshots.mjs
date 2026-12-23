import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { proxyUrl } from "../src/proxy/client.ts";
import { feeds } from "../src/queries/feeds.ts";

const snapshot = JSON.parse(
  await readFile("scripts/screenshot-data.json", "utf8"),
);
const time = new Date("2026-12-15T00:12:36Z");
const origin = "http://localhost";
function proxy(url) {
  return proxyUrl(url, { mode: "same-origin" });
}
const departures = proxy(feeds.departures);
const alerts = proxy(feeds.alerts);
const schedule = proxy(feeds.schedule);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage({
    colorScheme: "light",
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: "en-US",
    reducedMotion: "reduce",
    serviceWorkers: "block",
    timezoneId: "America/New_York",
    viewport: { height: 763, width: 390 },
  });
  await page.clock.setFixedTime(time);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname + url.search;
    if (path === departures || path === alerts)
      return route.fulfill({
        headers: { Date: time.toUTCString() },
        json: path === departures ? snapshot.departures : snapshot.alerts,
      });
    // The captured live rows already fill both boards.
    if (path === schedule) return route.fulfill({ status: 503 });
    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    try {
      await route.fulfill({ path: join("dist/client", file) });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(origin + "/?station=HOB&path=HOB%2CNEW");
  await page.locator("html.ready").waitFor();
  await page.locator(".train").nth(7).waitFor();
  await page.locator("#alerts-toggle").click();
  await page.locator("#alerts-panel:not([inert])").waitFor();
  await page.locator("#alerts-list li").first().waitFor();
  await page.screenshot({
    animations: "disabled",
    path: "docs/departure-board.jpg",
    quality: 95,
    type: "jpeg",
  });
  await page.locator("#alerts-toggle").click();
  await page.locator("#alerts-panel[inert]").waitFor({ state: "attached" });
  await page.locator("#primary").click();
  await page.locator("#station-map[open]").waitFor();
  await page.screenshot({
    animations: "disabled",
    path: "docs/station-picker.jpg",
    quality: 95,
    type: "jpeg",
  });
} finally {
  await browser.close();
}
