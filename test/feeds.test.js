import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { feeds } from "../src/feeds.js";
import { proxyRewrites, proxyUrl } from "../src/proxy.js";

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
