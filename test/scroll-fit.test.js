import assert from "node:assert/strict";
import test from "node:test";
import { bindPageScroll } from "../src/page-scroll.js";

test("scroll locking adapts to both viewport and content changes", (t) => {
  let locked;
  let contentChanged;
  const root = {
    clientHeight: 400,
    scrollHeight: 400,
    toggleAttribute(name, value) {
      assert.equal(name, "data-fits-screen");
      locked = value;
    },
  };
  const document = Object.assign(new EventTarget(), { documentElement: root });
  const viewport = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: false }),
    ResizeObserver: class {
      constructor(callback) {
        contentChanged = callback;
      }

      observe() {}
    },
    scrollY: 0,
  });
  const previousWindow = globalThis.window;
  const previousObserver = globalThis.ResizeObserver;
  globalThis.window = viewport;
  globalThis.ResizeObserver = viewport.ResizeObserver;
  t.after(() => {
    globalThis.window = previousWindow;
    globalThis.ResizeObserver = previousObserver;
  });

  bindPageScroll({ ownerDocument: document }, viewport);
  assert.equal(locked, true);
  root.scrollHeight = 500;
  contentChanged();
  assert.equal(locked, false);
  root.clientHeight = 500;
  viewport.dispatchEvent(new Event("resize"));
  assert.equal(locked, true);
});
