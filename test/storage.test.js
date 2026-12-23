import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const html = await readFile(
  new URL("../src/index.html", import.meta.url),
  "utf8",
);
const [, init] = html.match(/<script>([\s\S]*?)<\/script>/);

test("preferences are isolated by app path, with the root keys preserved", () => {
  const values = new Map();
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
  const storageAt = (path) => {
    const window = {};
    vm.runInNewContext(init, {
      document: {
        baseURI: "https://example.com" + path,
        documentElement: { dataset: {} },
        querySelectorAll: () => [],
      },
      localStorage,
      matchMedia: () => ({ matches: false }),
      URL,
      window,
    });
    return window.pathStorage;
  };
  const root = storageAt("/");
  const a = storageAt("/repo-a/?station=HOB");
  const b = storageAt("/repo-b/");
  const key = "path-station-view";
  root.setItem(key, "HOB");
  a.setItem(key, "NEW");
  b.setItem(key, "WTC");
  assert.equal(values.get(key), "HOB");
  assert.equal(storageAt("/repo-a/index.html").getItem(key), "NEW");
  assert.equal(b.getItem(key), "WTC");
  a.removeItem(key);
  assert.equal(a.getItem(key), null);
  assert.equal(root.getItem(key), "HOB");
  assert.equal(b.getItem(key), "WTC");

  // A reset only clears app-owned keys in its own directory.
  a.setItem(key, "NEW");
  a.setItem("path-time-offset", "42");
  a.setItem("path-theme", "dark");
  root.setItem("path-time-offset", "24");
  b.setItem("path-time-offset", "12");
  storageAt("/repo-a/path-nested/").setItem("path-time-offset", "6");
  values.set("repo-a/unrelated", "keep");
  a.clearExcept([key, "path-theme"]);
  assert.equal(a.getItem("path-time-offset"), null);
  assert.equal(a.getItem(key), "NEW");
  assert.equal(a.getItem("path-theme"), "dark");
  assert.equal(root.getItem("path-time-offset"), "24");
  assert.equal(b.getItem("path-time-offset"), "12");
  assert.equal(
    storageAt("/repo-a/path-nested/").getItem("path-time-offset"),
    "6",
  );
  assert.equal(values.get("repo-a/unrelated"), "keep");
  root.clearExcept([key]);
  assert.equal(root.getItem("path-time-offset"), null);
  assert.equal(root.getItem(key), "HOB");
  assert.equal(b.getItem("path-time-offset"), "12");
});
