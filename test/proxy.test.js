import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { constants } from "../src/constants.ts";
import { proxyRewrites, proxyUrl } from "../src/proxy/client.ts";
import { feeds } from "../src/queries/feeds.ts";

const allowlist = proxyRewrites(Object.values(feeds));
const source = await readFile(
  new URL("../src/proxy/worker.js", import.meta.url),
  "utf8",
);
const worker = (
  await import(
    "data:text/javascript;base64," +
      Buffer.from(
        "const assets = {}; const allowlist = " +
          JSON.stringify(allowlist) +
          "; const proxyRequestTimeoutMs = " +
          JSON.stringify(constants.proxyRequestTimeoutMs) +
          ";\n" +
          source,
      ).toString("base64")
  )
).default;

test("Worker mirrors original URL and response, allowing only approved GET paths", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(url);
    assert.equal(options.headers.Accept, "application/test");
    return new Response("upstream response", {
      headers: { "Content-Type": "text/plain", "Set-Cookie": "outside=1" },
      status: 418,
    });
  });
  const request = (path, method = "GET") =>
    worker.fetch(
      new Request("https://app.chatgpt.site" + path, {
        headers: { Accept: "application/test" },
        method,
      }),
    );
  for (const target of [...Object.values(feeds), feeds.alerts + "&hours=8"]) {
    const response = await request(proxyUrl(target, { mode: "same-origin" }));
    assert.equal(requests.at(-1), target);
    assert.equal(response.status, 418);
    assert.equal(response.headers.get("Content-Type"), "text/plain");
    assert.equal(await response.text(), "upstream response");
    assert.equal(response.headers.get("Set-Cookie"), null);
  }
  const count = requests.length;
  for (const path of [
    "/proxy/unknown",
    "/proxy/https/another.example/bin/portauthority/alerts",
    "/proxy/http/www.panynj.gov/bin/portauthority/alerts",
    "/api/alerts",
  ]) {
    assert.equal((await request(path)).status, 404);
  }
  assert.equal(
    (await request(proxyUrl(feeds.alerts, { mode: "same-origin" }), "POST"))
      .status,
    405,
  );
  assert.equal(requests.length, count);
});

test("Worker bounds upstream requests to one minute and forwards incoming cancellation", async (t) => {
  const controller = new AbortController();
  const timeout = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms) => {
    assert.equal(ms, 60_000);
    return timeout.signal;
  });
  let upstreamSignal;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    upstreamSignal = options.signal;
    return new Promise((resolve, reject) => {
      upstreamSignal.addEventListener(
        "abort",
        () => reject(upstreamSignal.reason),
        { once: true },
      );
    });
  });
  for (const source of [controller, timeout]) {
    const pending = worker.fetch(
      new Request(
        "https://app.chatgpt.site" +
          proxyUrl(feeds.departures, { mode: "same-origin" }),
        {
          signal:
            source === controller
              ? controller.signal
              : new AbortController().signal,
        },
      ),
    );
    assert.equal(upstreamSignal.aborted, false);
    source.abort();
    assert.equal(upstreamSignal.aborted, true);
    assert.equal((await pending).status, 502);
  }
});
