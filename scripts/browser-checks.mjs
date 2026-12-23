import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { proxyUrl } from "../src/proxy/client.ts";
import { feeds } from "../src/queries/feeds.ts";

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
    javaScriptEnabled = true,
    alertEvents = [],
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
    javaScriptEnabled,
    reducedMotion,
    serviceWorkers: "block",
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
    if (path === proxy(feeds.alerts))
      return route.fulfill({ json: alertEvents });
    if (path === proxy(feeds.schedule)) return route.fulfill({ status: 503 });
    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    return route.fulfill({ path: join("dist/client", file) });
  });
  await page.goto(origin + "/?" + query);
  if (javaScriptEnabled) {
    if (query) await page.locator(".train").first().waitFor();
    await page.locator("html.ready").waitFor();
  }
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

test("refresh taps trigger exactly one departure request", async (t) => {
  const { page, advance } = await openBoard(t);
  await advance(5000);
  let requests = 0;
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname + new URL(request.url()).search ===
      proxy(feeds.departures)
    )
      requests++;
  });
  await page.locator(".refresh").tap();
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector("#clock").textContent ===
      "10:00:05 AM ET",
  );
  assert.equal(requests, 1);
});

test("refresh activation follows the release position and ignores cancelled presses", async (t) => {
  const { page, advance } = await openBoard(t);
  const refresh = page.locator(".refresh");
  const box = await refresh.boundingBox();
  const center = [box.x + box.width / 2, box.y + box.height / 2];
  const outside = [box.x - 10, center[1]];
  const clock = page.locator("#clock");
  const requests = [];
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname + new URL(request.url()).search ===
      proxy(feeds.departures)
    )
      requests.push(request);
  });
  await advance(5000);
  await page.mouse.move(...center);
  await page.mouse.down();
  assert.equal(await refresh.getAttribute("data-pointer-press"), "inside");
  await page.mouse.move(...outside);
  assert.equal(await refresh.getAttribute("data-pointer-press"), "outside");
  await page.mouse.up();
  assert.equal(await refresh.getAttribute("data-pointer-press"), null);
  assert.equal(requests.length, 0);

  await page.mouse.move(...center);
  await page.mouse.down();
  await refresh.dispatchEvent("pointercancel", { pointerId: 1 });
  await page.mouse.up();
  assert.equal(await refresh.getAttribute("data-pointer-press"), null);
  assert.equal(requests.length, 0);

  await page.mouse.move(...center);
  await page.mouse.down();
  await page.mouse.move(...outside);
  await page.mouse.move(...center);
  assert.equal(await refresh.getAttribute("data-pointer-press"), "inside");
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector("#clock").textContent ===
      "10:00:05 AM ET",
  );
  assert.equal(requests.length, 1);
  assert.equal(await clock.textContent(), "10:00:05 AM ET");
  await advance(5000);
  await refresh.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector("#clock").textContent ===
      "10:00:10 AM ET",
  );
  assert.equal(requests.length, 2);
});

test("missing the long-press deadline outside does not restart the timer", async (t) => {
  const { page, advance } = await openBoard(t);
  const refresh = page.locator(".refresh");
  const box = await refresh.boundingBox();
  const center = [box.x + box.width / 2, box.y + box.height / 2];
  let navigations = 0;
  page.on("framenavigated", () => navigations++);
  await advance(5000);
  await page.mouse.move(...center);
  await page.mouse.down();
  await page.mouse.move(box.x - 10, center[1]);
  await new Promise((resolve) => setTimeout(resolve, 650));
  await page.mouse.move(...center);
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.equal(navigations, 0);
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector("#clock").textContent ===
      "10:00:05 AM ET",
  );
  assert.equal(navigations, 0);
});

test("station keyboard activation closes the map and restores focus", async (t) => {
  const { page } = await openBoard(t);
  const trigger = page.locator("#primary");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.locator("#station-map[open]").waitFor();
  await page.locator('[data-station="HOB"]').focus();
  await page.keyboard.press("Enter");
  await page.locator("#station-map[open]").waitFor({ state: "hidden" });
  await page.waitForFunction(
    () =>
      new URL(globalThis.location.href).searchParams.get("station") === "HOB" &&
      globalThis.document.activeElement?.id === "primary",
  );
});

test("keyboard neighbor selection stays open and each map session starts fresh", async (t) => {
  const { page } = await openBoard(t);
  const trigger = page.locator("#primary");
  const map = page.locator("#station-map");
  await trigger.click();
  await page.locator('[data-station="EXP"]').focus();
  await page.keyboard.press("Shift+Enter");
  await page.waitForFunction(
    () =>
      new URL(globalThis.location.href).searchParams.get("path") === "GRV,EXP",
  );
  assert.equal(await map.getAttribute("open"), "");
  assert.equal(
    await page.locator("#map-status").textContent(),
    "Grove Street, Exchange Place selected.",
  );
  assert.equal(await page.locator("main").getAttribute("inert"), "");
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => globalThis.document.activeElement?.id === "primary",
  );
  assert.equal(await map.getAttribute("open"), null);
  assert.equal(await page.locator("main").getAttribute("inert"), null);
  await trigger.click();
  assert.equal(
    await page.locator("#station-map-title").textContent(),
    "Choose a station",
  );
  await page.mouse.click(1, 1);
  await page.waitForFunction(
    () => !globalThis.document.querySelector("#station-map").open,
  );
  await page.waitForFunction(
    () => !globalThis.document.querySelector("main").inert,
  );
});

test("map pointer cancellation and holding do not change selection until release", async (t) => {
  const { page } = await openBoard(t);
  await page.locator("#primary").click();
  const diagram = page.locator("#map-diagram");
  const target = page.locator('[data-station="HOB"] .map-node');
  const box = await target.boundingBox();
  const center = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(...center);
  await page.mouse.down();
  assert.equal(
    await page.locator("#station-map-title").textContent(),
    "Hoboken",
  );
  await diagram.dispatchEvent("pointercancel", { pointerId: 1 });
  await page.mouse.up();
  assert.equal(
    await page.locator("#station-map-title").textContent(),
    "Choose a station",
  );
  assert.equal(new URL(page.url()).searchParams.get("station"), "GRV");
  assert.equal(await page.locator("#station-map").getAttribute("open"), "");
  await page.mouse.move(...center);
  await page.mouse.down();
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(new URL(page.url()).searchParams.get("station"), "GRV");
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      new URL(globalThis.location.href).searchParams.get("station") === "HOB",
  );
  assert.equal(await page.locator("#station-map").getAttribute("open"), null);
});

test("presses on blank map space do not capture or select a station", async (t) => {
  const { page } = await openBoard(t);
  await page.locator("#primary").click();
  const diagram = page.locator("#map-diagram");
  const blank = await diagram.evaluate((node) => {
    const area = node.getBoundingClientRect();
    const boxes = Array.from(node.querySelectorAll(".map-station")).flatMap(
      (button) => {
        const range = globalThis.document.createRange();
        range.selectNodeContents(button.querySelector(".map-station-name"));
        return [
          button.querySelector(".map-node").getBoundingClientRect(),
          range.getBoundingClientRect(),
        ];
      },
    );
    for (let y = area.top + 5; y < area.bottom - 5; y += 5)
      for (let x = area.left + 5; x < area.right - 5; x += 5)
        if (
          boxes.every(
            (box) =>
              Math.hypot(
                Math.max(box.left - x, 0, x - box.right),
                Math.max(box.top - y, 0, y - box.bottom),
              ) > 35,
          )
        )
          return [x, y];
  });
  assert.ok(blank);
  await page.mouse.move(...blank);
  await page.mouse.down();
  const box = await page
    .locator('[data-station="HOB"] .map-node')
    .boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.up();
  assert.equal(
    await page.locator("#station-map-title").textContent(),
    "Choose a station",
  );
  assert.equal(await page.locator("#station-map").getAttribute("open"), "");
  assert.equal(new URL(page.url()).searchParams.get("station"), "GRV");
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
          board: keyframes(document.querySelector(".unit")),
          escapedRows: outsideRows.filter((row) => {
            const bounds = row.getBoundingClientRect();
            return row.contains(
              document.elementFromPoint(
                bounds.x + bounds.width / 2,
                bounds.y + bounds.height / 2,
              ),
            );
          }).length,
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
  assert.ok(filtered.board.length > 0);
  assert.ok(
    parseFloat(filtered.board[0].height) >
      parseFloat(filtered.board.at(-1).height),
  );
  assert.equal(
    await page.locator(".departures").getAttribute("data-hide-directions"),
    "",
  );
  await page
    .locator(".unit")
    .evaluate((slot) =>
      Promise.all(slot.getAnimations().map((animation) => animation.finished)),
    );

  const cleared = await clickAndInspect(".route-clear-to");
  assert.deepEqual(
    cleared.rows.map((row) => row.target),
    messages.map((message) => message.target),
  );
  assert.ok(cleared.outsideRows > 0);
  assert.equal(cleared.escapedRows, 0);
  assert.ok(cleared.board.length > 0);
  assert.ok(
    parseFloat(cleared.board[0].height) <
      parseFloat(cleared.board.at(-1).height),
  );
  assert.equal(
    await page.locator(".departures").getAttribute("data-hide-directions"),
    null,
  );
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

test("JavaScript-disabled browsers show a fallback and React owns the entire board", async (t) => {
  const fallback = await openBoard(t, { javaScriptEnabled: false, query: "" });
  assert.equal(await fallback.page.locator("#app > *").count(), 0);
  assert.equal(await fallback.page.locator("button").count(), 0);
  const message = fallback.page.locator("noscript main");
  assert.equal(await message.isVisible(), true);
  assert.equal(
    (await message.textContent()).trim(),
    "Turn on JavaScript to view live departures.",
  );
  const app = await openBoard(t, { query: "" });
  assert.equal(
    await app.page.locator("#primary-name").textContent(),
    "Choose a station",
  );
  assert.equal(await app.page.locator(".train").count(), 0);
  assert.equal(
    await app.page.locator("#alerts-label").textContent(),
    "No service alerts",
  );
});

test("To filters across boards, survives reachable From changes, and clears for impossible routes", async (t) => {
  const wtc = message("World Trade Center", 120);
  const nwk = message(
    "Newark",
    180,
    "D93A30",
    initialTime.toISOString(),
    "NWK",
  );
  const street = message(
    "33rd Street",
    240,
    "FF9900",
    initialTime.toISOString(),
    "33S",
  );
  const { page } = await openBoard(t, {
    query: "station=GRV&path=GRV%2CEXP",
    results: [
      station("GRV", [wtc, nwk, street]),
      station("EXP", [wtc, nwk]),
      station("CHR", [street]),
    ],
  });
  const swap = page.locator(".route-swap");
  assert.equal(await swap.isVisible(), false);
  await page.locator(".destination[data-target=WTC]").first().click();
  assert.deepEqual(await page.locator(".destination").allTextContents(), [
    "World Trade Center",
    "World Trade Center",
  ]);
  assert.equal(await swap.isVisible(), true);
  assert.equal(
    await page.locator(".departures[data-hide-directions]").count(),
    2,
  );
  async function choose(code) {
    await page.locator('[data-station="' + code + '"]').focus();
    await page.keyboard.press("Enter");
    await page.locator("#station-map[open]").waitFor({ state: "hidden" });
  }
  await page.locator("#primary").click();
  await choose("EXP");
  assert.equal(new URL(page.url()).searchParams.get("toPath"), "WTC");
  await swap.click();
  assert.equal(new URL(page.url()).searchParams.get("station"), "WTC");
  assert.equal(new URL(page.url()).searchParams.get("toPath"), "EXP");
  await page.locator(".route-clear-from").click();
  await page.locator("#station-map[open]").waitFor();
  assert.equal(await swap.isVisible(), false);
  await choose("CHR");
  assert.equal(new URL(page.url()).searchParams.get("toPath"), null);
  assert.equal(new URL(page.url()).searchParams.get("station"), "CHR");
  assert.equal(await swap.isVisible(), false);
});

test("choosing To on the map matches trains serving an intermediate stop and survives reload", async (t) => {
  const { page } = await openBoard(t);
  await page.locator("#destination-picker").click();
  await page.locator('[data-station="EXP"]').focus();
  await page.keyboard.press("Enter");
  await page.locator("#station-map[open]").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".train").count(), 1);
  assert.equal(new URL(page.url()).searchParams.get("toPath"), "EXP");
  await page.reload();
  await page.locator("html.ready").waitFor();
  assert.equal(
    await page.locator(".destination").textContent(),
    "World Trade Center",
  );
  assert.equal(await page.locator(".route-swap").isVisible(), true);
  await page.locator(".route-clear-to").click();
  assert.equal(await page.locator(".route-swap").isVisible(), false);
});

test("direction headings filter by their services and cannot be swapped", async (t) => {
  const { page } = await openBoard(t, {
    results: [
      station("GRV", [
        message("World Trade Center", 120),
        message("Newark", 180, "D93A30", initialTime.toISOString(), "NWK"),
      ]),
    ],
  });
  await page.locator('.direction-heading[data-direction="right"]').click();
  assert.deepEqual(await page.locator(".destination").allTextContents(), [
    "World Trade Center",
  ]);
  assert.equal(await page.locator(".route-swap").isVisible(), false);
  assert.equal(new URL(page.url()).searchParams.get("filter"), "direction");
  await page.locator(".route-clear-to").click();
  assert.equal(await page.locator(".train").count(), 2);
});

test("a station alert opens the panel and restores focus to its toggle", async (t) => {
  const { page } = await openBoard(t, {
    alertEvents: [
      {
        ebid: "station-notice",
        messageid: "latest",
        sentdate2: "/Date(1796137200000)/",
        SentMessage: "Grove Street station notice.",
        state: "Open",
      },
    ],
  });
  const stationAlert = page.locator(".station-alert");
  await stationAlert.waitFor();
  await stationAlert.click();
  await page.waitForFunction(
    () => globalThis.document.activeElement?.id === "alerts-toggle",
  );
  assert.equal(
    await page.locator("#alerts-toggle").getAttribute("aria-expanded"),
    "true",
  );
  assert.equal(await page.locator("#alerts-panel").getAttribute("inert"), null);
});
test("expanded alert history keeps its state after a refresh", async (t) => {
  const alertEvents = [
    {
      ebid: "event",
      messageid: "latest",
      sentdate2: "/Date(1796137200000)/",
      SentMessage: "New notice",
      state: "Open",
    },
    {
      ebid: "event",
      messageid: "earlier",
      sentdate2: "/Date(1796137100000)/",
      SentMessage: "Previous notice",
      state: "Open",
    },
  ];
  const { page, refresh } = await openBoard(t, { alertEvents });
  await page.locator("#alerts-toggle").click();
  const toggle = page.locator(".alert-history-toggle");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  alertEvents.unshift({
    ebid: "event",
    messageid: "newest",
    sentdate2: "/Date(1796137300000)/",
    SentMessage: "Changed notice",
    state: "Open",
  });
  await refresh();
  await page.waitForFunction(() =>
    globalThis.document
      .querySelector(".alert-update")
      ?.textContent.includes("Changed notice"),
  );
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.equal(await toggle.textContent(), "2 earlier updates");
});

test("a focused train retains focus after its row changes position", async (t) => {
  const wtc = message(
    "World Trade Center",
    120,
    "D93A30",
    initialTime.toISOString(),
    "WTC",
  );
  const nwk = message(
    "33rd Street",
    150,
    "FF9900",
    initialTime.toISOString(),
    "33S",
  );
  const results = [station("GRV", [wtc, nwk])];
  const { page, refresh } = await openBoard(t, { results });
  const target = page.locator(".destination[data-target=WTC]");
  await target.focus();
  const key = await target.evaluate(
    (node) => node.closest(".train").dataset.rowKey,
  );
  wtc.secondsToArrival = 150;
  nwk.secondsToArrival = 120;
  await refresh();
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector(".destination").dataset.target ===
      "33S",
  );
  assert.equal(
    await target.evaluate((node) => node.closest(".train").dataset.rowKey),
    key,
  );
  assert.equal(
    await target.evaluate((node) => node === globalThis.document.activeElement),
    true,
  );
});

// Preserve: Tapping the PATH logo should always switch between light and dark.
// Follow the system when the new appearance matches it; otherwise keep a fixed
// theme until the next tap.
test("theme preference follows the system only in auto and survives React mounting", async (t) => {
  const { page } = await openBoard(t);
  const wordmark = page.locator(".wordmark");
  const html = page.locator("html");

  async function changeSystem(colorScheme) {
    await page.evaluate(() => {
      const root = globalThis.document.documentElement;
      delete root.dataset.systemThemeChanged;
      globalThis.matchMedia("(prefers-color-scheme: dark)").addEventListener(
        "change",
        () => {
          root.dataset.systemThemeChanged = "true";
        },
        { once: true },
      );
    });
    await page.emulateMedia({ colorScheme });
    await page.locator('html[data-system-theme-changed="true"]').waitFor();
  }

  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(
    () => globalThis.document.documentElement.dataset.theme === "light",
  );
  await wordmark.click();
  assert.equal(await html.getAttribute("data-theme"), "dark");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "true");

  await changeSystem("dark");
  assert.equal(await html.getAttribute("data-theme"), "dark");
  await page.reload();
  await page.locator("html.ready").waitFor();
  assert.equal(await html.getAttribute("data-theme"), "dark");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "true");

  await wordmark.click();
  assert.equal(await html.getAttribute("data-theme"), "light");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "true");
  await wordmark.click();
  assert.equal(await html.getAttribute("data-theme"), "dark");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "false");
  await wordmark.click();
  assert.equal(await html.getAttribute("data-theme"), "light");
  await changeSystem("light");
  assert.equal(await html.getAttribute("data-theme"), "light");
  await page.reload();
  await page.locator("html.ready").waitFor();
  assert.equal(await html.getAttribute("data-theme"), "light");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "true");

  await wordmark.click();
  assert.equal(await html.getAttribute("data-theme"), "dark");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "true");
  await wordmark.click();
  assert.equal(await html.getAttribute("data-theme"), "light");
  assert.equal(await wordmark.getAttribute("aria-pressed"), "false");
  await changeSystem("dark");
  await page.waitForFunction(
    () => globalThis.document.documentElement.dataset.theme === "dark",
  );
  assert.equal(await wordmark.getAttribute("aria-pressed"), "false");
});

test("long press cancels in-flight refresh before navigation", async (t) => {
  const { page, refresh } = await openBoard(t, {
    reducedMotion: "no-preference",
  });
  const aborted = Promise.withResolvers();
  await page.exposeFunction("reportRefreshAbort", () => aborted.resolve());
  await page.evaluate((departureUrl) => {
    const fetch = globalThis.fetch;
    globalThis.fetch = (input, options) => {
      if (input !== departureUrl) return fetch(input, options);
      return new Promise((resolve, reject) => {
        options.signal.addEventListener(
          "abort",
          () => {
            void globalThis.reportRefreshAbort();
            reject(options.signal.reason);
          },
          { once: true },
        );
      });
    };
  }, proxy(feeds.departures));
  await refresh();
  await page.locator('.refresh[aria-busy="true"]').waitFor();
  const button = await page.locator(".refresh").boundingBox();
  await page.mouse.move(
    button.x + button.width / 2,
    button.y + button.height / 2,
  );
  const navigation = page.waitForEvent("framenavigated");
  await page.mouse.down();
  await page.mouse.move(button.x - 10, button.y + button.height / 2);
  await page.mouse.move(
    button.x + button.width / 2,
    button.y + button.height / 2,
  );
  await Promise.race([
    aborted.promise,
    navigation.then(() => {
      throw Error("Navigation started before the refresh was cancelled");
    }),
  ]);
  await navigation;
  await page.mouse.up();
  await page.locator("html.ready").waitFor();
  assert.equal(await page.locator("#feed-status").textContent(), "Live");
});
