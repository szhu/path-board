import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const snapshot = JSON.parse(
  await readFile("scripts/screenshot-data.json", "utf8"),
);
const date = new Date("2026-12-15T00:12:36Z");
const origin = "http://localhost";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const { default: worker } = await import("../dist/server/index.js");

// Run the revision's own feed adapter against the saved PATH responses.
const now = Date.now;
const fetch = globalThis.fetch;
Date.now = () => date.valueOf();
globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const headers = { Date: date.toUTCString() };
  if (url.pathname.endsWith("/ridepath.json"))
    return Response.json(snapshot.departures, { headers });
  if (url.pathname.endsWith("/alerts"))
    return Response.json(snapshot.alerts, { headers });
  return new Response(null, { headers, status: 503 });
};

try {
  const page = await browser.newPage({
    colorScheme: "light",
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: "en-US",
    reducedMotion: "reduce",
    timezoneId: "America/New_York",
    viewport: { height: 763, width: 390 },
  });
  await page.clock.setFixedTime(date);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();

    const response = await worker.fetch(new Request(url));
    return route.fulfill({
      body: Buffer.from(await response.arrayBuffer()),
      headers: Object.fromEntries(response.headers),
      status: response.status,
    });
  });

  await page.goto(origin + "/?station=HOB&adjacent=NEW");
  await page.locator(".train").first().waitFor();
  await page.waitForLoadState("networkidle");
  await mkdir("docs", { recursive: true });
  const options = { animations: "disabled", quality: 95, type: "jpeg" };
  await page.locator("#alerts-toggle").click();
  await page.locator("#alerts-panel:not([inert])").waitFor();
  await page.locator("#alerts-list li").first().waitFor();
  await page.screenshot({ ...options, path: "docs/departure-board.jpg" });
  await page.locator("#alerts-toggle").click();
  await page.locator("#alerts-panel[inert]").waitFor({ state: "attached" });
  await page.locator("#primary").click();
  await page.locator("#station-map[open]").waitFor();
  await page.screenshot({ ...options, path: "docs/station-picker.jpg" });
} finally {
  Date.now = now;
  globalThis.fetch = fetch;
  await browser.close();
}
