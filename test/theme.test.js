import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const html = await readFile(
  new URL("../src/index.html", import.meta.url),
  "utf8",
);
const [, init] = html.match(/<script>([\s\S]*?)<\/script>/);

test("first paint reads the scoped saved theme before React mounts", () => {
  for (const saved of [null, "auto", "light", "dark", "unexpected"]) {
    const preference = saved === "light" || saved === "dark" ? saved : "auto";
    for (const dark of [false, true]) {
      const root = { dataset: {} };
      const window = {};
      const meta = {};
      vm.runInNewContext(init, {
        document: {
          baseURI: "https://example.com/app/",
          documentElement: root,
          querySelectorAll: () => [meta],
        },
        localStorage: {
          getItem(key) {
            assert.equal(key, "app/path-theme");
            return saved;
          },
        },
        matchMedia: () => ({ matches: dark }),
        URL,
        window,
      });
      assert.equal(window.pathInitialThemePreference, preference);
      const theme =
        preference === "auto" ? (dark ? "dark" : "light") : preference;
      assert.equal(root.dataset.theme, theme);
      assert.equal(meta.content, theme === "dark" ? "#101c2a" : "#d9eff9");
    }
  }
});
