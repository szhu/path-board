import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const html = await readFile(
  new URL("../src/index.html", import.meta.url),
  "utf8",
);
const [, init] = html.match(/<script>([\s\S]*?)<\/script>/);

// Preserve: Tapping the PATH logo should toggle between auto and the mode
// that's always the one that the system isn't currently in.
test("both logo toggle modes continue following changes in system appearance", () => {
  const values = new Map();
  const root = { dataset: {} };
  const system = Object.assign(new EventTarget(), { matches: false });
  const logo = Object.assign(new EventTarget(), { setAttribute() {} });
  let loaded = false;
  const document = Object.assign(new EventTarget(), {
    baseURI: "https://example.com/",
    documentElement: root,
    querySelector: () => (loaded ? logo : null),
    querySelectorAll: () => [],
  });

  vm.runInNewContext(init, {
    document,
    Event,
    getComputedStyle: () => ({ getPropertyValue: () => "#fff" }),
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
    matchMedia: () => system,
    URL,
    window: {},
  });
  assert.equal(root.dataset.theme, "light");
  loaded = true;
  document.dispatchEvent(new Event("DOMContentLoaded"));
  system.matches = true;
  system.dispatchEvent(new Event("change"));
  assert.equal(root.dataset.theme, "dark");
  logo.dispatchEvent(new Event("click"));
  assert.equal(root.dataset.theme, "light");
  system.matches = false;
  system.dispatchEvent(new Event("change"));
  assert.equal(root.dataset.theme, "dark");
  logo.dispatchEvent(new Event("click"));
  assert.equal(root.dataset.theme, "light");
});
