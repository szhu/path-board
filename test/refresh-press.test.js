import assert from "node:assert/strict";
import test from "node:test";
import { bindRefreshPress } from "../src/refresh-press.ts";

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const button = new EventTarget();
  const attrs = new Map();
  button.setPointerCapture = () => {};
  button.getBoundingClientRect = () => ({
    bottom: 40,
    left: 0,
    right: 40,
    top: 0,
  });
  button.setAttribute = (key, value) => attrs.set(key, value);
  button.removeAttribute = (key) => attrs.delete(key);
  const actions = [];
  bindRefreshPress(button, {
    isReloading: () => actions.includes("reload"),
    onRefresh: () => actions.push("refresh"),
    onReload: () => actions.push("reload"),
  });
  function send(type, x = 10, detail = 1) {
    const event = new Event(type);
    for (const [key, value] of Object.entries({
      button: 0,
      clientX: x,
      clientY: 10,
      detail,
      isPrimary: true,
      pointerId: 1,
      pointerType: detail ? "touch" : "",
    }))
      Object.defineProperty(event, key, { value });
    button.dispatchEvent(event);
  }
  return {
    actions,
    send,
    state: () => attrs.get("data-pointer-press"),
    tick: (ms) => t.mock.timers.tick(ms),
  };
}

test("refresh activates on release inside, and visual feedback follows movement", (t) => {
  const { send, actions, state, tick } = setup(t);
  send("pointerdown");
  assert.equal(state(), "inside");
  send("pointermove", 50);
  assert.equal(state(), "outside");
  send("pointermove", 10);
  assert.equal(state(), "inside");
  tick(499);
  send("pointerup");
  send("click");
  assert.equal(state(), undefined);
  assert.deepEqual(actions, ["refresh"]);
  tick(500);
  assert.deepEqual(actions, ["refresh"]);
});

test("full reload fires at 500 ms inside and suppresses regular refresh", (t) => {
  const { send, actions, tick } = setup(t);
  send("pointerdown");
  send("pointermove", 50);
  tick(499);
  send("pointermove");
  assert.deepEqual(actions, []);
  tick(1);
  assert.deepEqual(actions, ["reload"]);
  send("pointerup");
  send("click");
  assert.deepEqual(actions, ["reload"]);
});

test("missing the hold deadline outside does not restart the timer", (t) => {
  const { send, actions, tick } = setup(t);
  send("pointerdown");
  send("pointermove", 50);
  tick(500);
  send("pointermove");
  tick(2000);
  assert.deepEqual(actions, []);
  send("pointerup");
  send("click");
  assert.deepEqual(actions, ["refresh"]);
});

test("releasing outside or cancellation never activates; keyboard clicks still do", (t) => {
  const { send, actions, tick, state } = setup(t);
  send("pointerdown");
  send("pointerup", 50);
  send("click", 50);
  send("pointerdown");
  send("pointercancel");
  tick(500);
  assert.equal(state(), undefined);
  assert.deepEqual(actions, []);
  send("click", 10, 0);
  assert.deepEqual(actions, ["refresh"]);
});
