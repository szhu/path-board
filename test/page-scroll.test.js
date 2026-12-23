import assert from "node:assert/strict";
import test from "node:test";
import { bindPageScroll } from "../src/ui/app/scroll.ts";

function setup(reducedMotion = false, supportsScrollEnd = true) {
  let locked = false;
  const calls = [];
  const root = {
    clientHeight: 400,
    scrollHeight: 800,
    toggleAttribute(name, value) {
      assert.equal(name, "data-fits-screen");
      locked = value;
    },
  };
  const document = Object.assign(new EventTarget(), { documentElement: root });
  if (supportsScrollEnd) document.onscrollend = null;
  const viewport = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: reducedMotion }),
    ResizeObserver: class {
      observe() {}
    },
    scrollTo(options) {
      calls.push(options);
      if (options.behavior === "instant") this.scrollY = options.top;
    },
    scrollY: 200,
  });
  bindPageScroll({ ownerDocument: document }, viewport);
  function resize(height) {
    root.clientHeight = height;
    viewport.dispatchEvent(new Event("resize"));
  }
  function scroll(y, ended = false) {
    viewport.scrollY = y;
    document.dispatchEvent(new Event(ended ? "scrollend" : "scroll"));
  }
  return { calls, locked: () => locked, resize, scroll, viewport };
}

test("scroll locking waits until scrollend at the top with content that fits", () => {
  const { calls, locked, resize, scroll } = setup();
  resize(900);
  assert.equal(locked(), false);
  assert.deepEqual(calls, [{ behavior: "smooth", left: 0, top: 0 }]);
  resize(901);
  scroll(20);
  assert.equal(locked(), false);
  assert.equal(calls.length, 1);
  scroll(0);
  assert.equal(locked(), false);
  scroll(0, true);
  assert.equal(locked(), true);
});

test("scrollend away from the top doesn't lock the page", () => {
  const { calls, locked, resize, scroll } = setup();
  resize(900);
  scroll(20, true);
  assert.equal(locked(), false);
  assert.equal(calls.length, 2);
});

test("resize locks immediately at the top, without waiting for a scroll event", () => {
  const { calls, locked, resize, scroll } = setup();
  scroll(0);
  resize(900);
  assert.equal(locked(), true);
  assert.deepEqual(calls, []);
});

test("reduced motion skips smooth scrolling", () => {
  const { calls, locked, resize } = setup(true);
  resize(900);
  assert.equal(locked(), true);
  assert.deepEqual(calls, [{ behavior: "instant", left: 0, top: 0 }]);
});

test("a second resize can cancel the return to the top without locking", () => {
  const { calls, locked, resize, scroll, viewport } = setup();
  resize(900);
  scroll(90);
  resize(400);
  scroll(90, true);
  assert.equal(locked(), false);
  assert.equal(viewport.scrollY, 90);
  assert.equal(calls.at(-1).behavior, "instant");
});

test("older browsers lock when the scroll event reaches the top", () => {
  const { locked, resize, scroll } = setup(false, false);
  resize(900);
  scroll(20);
  assert.equal(locked(), false);
  scroll(0);
  assert.equal(locked(), true);
});
