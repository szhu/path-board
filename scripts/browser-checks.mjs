import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { feeds } from "../src/data/feeds.ts";
import { proxyUrl } from "../src/proxy.ts";

function proxy(url) {
  return proxyUrl(url, { mode: "same-origin" });
}

const initialTime = new Date("2026-12-01T15:00:00Z");

function message(
  headSign,
  secondsToArrival,
  lineColor = "D93A30",
  lastUpdated = initialTime.toISOString(),
  target = "WTC",
) {
  return { headSign, lastUpdated, lineColor, secondsToArrival, target };
}

function station(consideredStation, messages) {
  return { consideredStation, destinations: [{ messages }] };
}

async function openBoard(
  t,
  {
    query = "station=GRV",
    reducedMotion = "reduce",
    results = [station("GRV", [message("World Trade Center", 120)])],
  } = {},
) {
  let time = initialTime;
  let failed = false;
  const origin = "http://localhost";
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    reducedMotion,
    viewport: { height: 844, width: 390 },
  });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(time);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname + url.search;
    if (path === proxy(feeds.departures)) {
      if (failed) return route.fulfill({ status: 503 });
      return route.fulfill({
        headers: { Date: time.toUTCString() },
        json: { results },
      });
    }
    if (path === proxy(feeds.alerts)) return route.fulfill({ json: [] });
    if (path === proxy(feeds.schedule)) return route.fulfill({ status: 503 });
    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    return route.fulfill({ path: join("dist/client", file) });
  });
  await page.goto(origin + "/?" + query);
  await page.locator(".train").first().waitFor();
  await page.locator("html.ready").waitFor();
  return {
    async advance(ms) {
      time = new Date(+time + ms);
      await page.clock.setFixedTime(time);
    },
    failRefresh() {
      failed = true;
    },
    page,
    refresh() {
      return page.locator(".refresh").evaluate((button) => button.click());
    },
  };
}

test("the retrieval clock changes only after a successful refresh", async (t) => {
  const { page, advance, refresh, failRefresh } = await openBoard(t);
  const clock = page.locator("#clock");
  assert.equal(await clock.textContent(), "10:00:00 AM ET");
  await advance(5000);
  assert.equal(await clock.textContent(), "10:00:00 AM ET");
  await refresh();
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector("#clock").textContent ===
      "10:00:05 AM ET",
  );
  assert.equal(await clock.textContent(), "10:00:05 AM ET");
  failRefresh();
  await refresh();
  await page.waitForFunction(
    () => globalThis.document.querySelector("#clock").hidden,
  );
  assert.equal(
    await page.locator("#feed-status").textContent(),
    "Couldn’t refresh",
  );
  assert.equal(await page.locator(".train").count(), 1);
});

test("dragging across adjacent stations commits the selection and closes the map", async (t) => {
  const { page } = await openBoard(t);
  await page.locator("#primary").click();
  await page.locator("#station-map[open]").waitFor();
  async function center(code) {
    const box = await page
      .locator('[data-station="' + code + '"] .map-node')
      .boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }
  await page.mouse.move(...(await center("HOB")));
  await page.mouse.down();
  await page.mouse.move(...(await center("NEW")), { steps: 10 });
  await page.mouse.move(...(await center("EXP")), { steps: 10 });
  await page.mouse.up();
  await page.locator("#station-map[open]").waitFor({ state: "hidden" });
  await page.waitForFunction(
    () =>
      new URL(globalThis.location.href).searchParams.get("station") === "HOB",
  );
  const params = new URL(page.url()).searchParams;
  assert.equal(params.get("path"), "HOB,NEW,EXP");
});

test("unusable departure entries stay visible after valid rows", async (t) => {
  const messages = [
    message("Incomplete ETA", null),
    message(
      "Old prediction",
      420,
      "D93A30",
      new Date(+initialTime - 360_000).toISOString(),
    ),
    message("Invalid color", 90, "garbage"),
    message("Valid prediction", 120),
    null,
    message(
      "Expired departure",
      0,
      "D93A30",
      new Date(+initialTime - 301_000).toISOString(),
    ),
  ];
  const { page } = await openBoard(t, {
    results: [station("GRV", messages)],
  });
  const rows = page.locator(".train");
  await rows.nth(4).waitFor();
  const names = await rows.locator(".destination").allTextContents();
  assert.deepEqual(names, [
    "Old prediction",
    "Valid prediction",
    "Incomplete ETA",
    "Invalid color",
    "?",
  ]);
  assert.equal(await rows.nth(2).locator(".eta").textContent(), "?");
  assert.equal(await rows.nth(4).locator(".eta").textContent(), "?");
  assert.equal(await rows.first().getAttribute("data-unconfirmed"), "");
});

test("rotating back to portrait restores the top before locking page scroll", async (t) => {
  const messages = Array.from({ length: 4 }, (_, index) =>
    message("World Trade Center", 120 + index * 60),
  );
  const { page } = await openBoard(t, {
    query: "station=GRV&path=GRV%2CEXP",
    reducedMotion: "no-preference",
    results: [station("GRV", messages), station("EXP", messages)],
  });
  await page.waitForFunction(() =>
    globalThis.document.documentElement.hasAttribute("data-fits-screen"),
  );
  await page.setViewportSize({ height: 390, width: 844 });
  await page.waitForFunction(
    () => !globalThis.document.documentElement.hasAttribute("data-fits-screen"),
  );
  await page.evaluate(() =>
    globalThis.scrollTo(0, globalThis.document.documentElement.scrollHeight),
  );
  await page.waitForFunction(() => globalThis.scrollY > 0);
  await page.setViewportSize({ height: 844, width: 390 });
  await page.waitForFunction(() =>
    globalThis.document.documentElement.hasAttribute("data-fits-screen"),
  );
  assert.equal(await page.evaluate(() => globalThis.scrollY), 0);
});

test("filter changes animate the board and reveal rows without sliding unrelated trains in", async (t) => {
  const messages = [
    ["WTC", "World Trade Center", "D93A30"],
    ["33S", "33rd Street", "FF9900"],
    ["WTC", "World Trade Center", "D93A30"],
    ["33S", "33rd Street", "FF9900"],
    ["WTC", "World Trade Center", "D93A30"],
  ].map(([target, name, color], index) =>
    message(name, 60 * (index + 1), color, initialTime.toISOString(), target),
  );
  const { page } = await openBoard(t, {
    reducedMotion: "no-preference",
    results: [station("GRV", messages)],
  });
  await page.locator(".train").nth(4).waitFor();

  // Inspect the actual browser animations immediately after the interaction,
  // independent of how quickly Chromium renders individual frames.
  async function clickAndInspect(selector) {
    return page
      .locator(selector)
      .first()
      .evaluate((element) => {
        element.click();
        const document = element.ownerDocument;
        const keyframes = (node) =>
          node
            .getAnimations()
            .flatMap((animation) => animation.effect.getKeyframes());
        const outsideRows = [...document.querySelectorAll(".train")].filter(
          (row) => {
            const bounds = row.getBoundingClientRect();
            return (
              bounds.top >
                row.closest(".unit").getBoundingClientRect().bottom &&
              bounds.bottom < document.documentElement.clientHeight
            );
          },
        );
        return {
          escapedRows: outsideRows.filter((row) => {
            const bounds = row.getBoundingClientRect();
            return row.contains(
              document.elementFromPoint(
                bounds.x + bounds.width / 2,
                bounds.y + bounds.height / 2,
              ),
            );
          }).length,
          filter: keyframes(document.querySelector(".filter-slot")),
          outsideRows: outsideRows.length,
          rows: [...document.querySelectorAll(".train")].map((row) => ({
            frames: keyframes(row),
            target: row.querySelector(".destination").dataset.target,
          })),
        };
      });
  }

  const filtered = await clickAndInspect('.destination[data-target="33S"]');
  assert.deepEqual(
    filtered.rows.map((row) => row.target),
    ["33S", "33S"],
  );
  assert.ok(filtered.filter.length > 0);
  assert.equal(filtered.filter[0].height, "0px");
  assert.ok(parseFloat(filtered.filter.at(-1).height) > 0);
  await page
    .locator(".filter-slot")
    .evaluate((slot) =>
      Promise.all(slot.getAnimations().map((animation) => animation.finished)),
    );

  const cleared = await clickAndInspect("#clear-destination");
  assert.deepEqual(
    cleared.rows.map((row) => row.target),
    messages.map((message) => message.target),
  );
  assert.ok(cleared.outsideRows > 0);
  assert.equal(cleared.escapedRows, 0);
  assert.ok(cleared.filter.length > 0);
  assert.equal(cleared.filter.at(-1).height, "0px");
  for (const row of cleared.rows.filter((row) => row.target === "WTC")) {
    assert.ok(row.frames.length > 0);
    assert.ok(row.frames.every((frame) => !frame.transform));
  }
  assert.ok(
    cleared.rows.some(
      (row) =>
        row.target === "33S" && row.frames.some((frame) => frame.transform),
    ),
  );
});

test("SVG route endpoints track the station layout when the viewport changes", async (t) => {
  const { page } = await openBoard(t);
  await page.locator("#primary").click();
  for (const viewport of [
    { height: 844, width: 390 },
    { height: 390, width: 844 },
    { height: 640, width: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(() => {
      const diagram = globalThis.document.querySelector("#map-diagram");
      const dot = diagram
        .querySelector('[data-station="NWK"] .map-node')
        .getBoundingClientRect();
      const svg = diagram.querySelector("svg");
      const area = svg.getBoundingClientRect();
      const x = dot.left + dot.width / 2 - area.left;
      const y = dot.top + dot.height / 2 - area.top;
      return (
        Math.abs(svg.viewBox.baseVal.width - area.width) < 0.01 &&
        Math.abs(svg.viewBox.baseVal.height - area.height) < 0.01 &&
        [...svg.querySelectorAll("polyline")].some((lane) =>
          [
            lane.points.getItem(0),
            lane.points.getItem(lane.points.length - 1),
          ].some((point) => Math.hypot(x - point.x, y - point.y) < 0.2),
        )
      );
    });
  }
});
