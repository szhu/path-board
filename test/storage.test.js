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
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
  const storageAt = (path) => {
    const window = {};
    vm.runInNewContext(init, {
      document: {
        addEventListener: () => {},
        baseURI: "https://example.com" + path,
        documentElement: { dataset: {} },
        querySelector: () => null,
      },
      localStorage,
      matchMedia: () => ({ addEventListener: () => {}, matches: false }),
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
});
