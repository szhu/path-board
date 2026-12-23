import assert from "node:assert/strict";
import test from "node:test";
import { departedExpiry, predictionExpiry } from "../src/transit/departures.ts";
import { countdown } from "../src/ui/boards/countdown.ts";

test("countdown boundaries exactly follow the displayed rounded minutes", () => {
  const train = { arrivesAt: 180_000 };
  assert.deepEqual(countdown(train, 0), {
    departed: false,
    minutes: 3,
    nextChange: 30_001,
  });
  assert.equal(countdown(train, 30_000).minutes, 3);
  assert.deepEqual(countdown(train, 30_001), {
    departed: false,
    minutes: 2,
    nextChange: 90_001,
  });
  assert.deepEqual(countdown(train, 150_001), {
    departed: false,
    minutes: 0,
    nextChange: 180_001,
  });
  assert.deepEqual(countdown(train, 180_001), {
    departed: true,
    minutes: 0,
    nextChange: 480_000,
  });
});
test("scheduled departure removal is a countdown boundary", () => {
  assert.deepEqual(countdown({ arrivesAt: 1000, scheduled: true }, 1000), {
    departed: false,
    minutes: 0,
    nextChange: 1001,
  });
  assert.equal(countdown({ arrivesAt: null }, 1000).nextChange, Infinity);
});

// During the systemwide PATH disruption on 2026-12-13, stale predictions
// accumulated as departed rows.

// Preserve: Remove departeds 5m after they pass, because at that point there is
// likely no way they are still near the station.
test("departed rows expire exactly five minutes after the prediction", () => {
  const train = { arrivesAt: 180_000 };
  assert.equal(departedExpiry(train), 480_000);
  assert.equal(countdown(train, 479_999).nextChange, 480_000);
  assert.equal(countdown(train, 480_000).nextChange, Infinity);
  assert.equal(departedExpiry({ arrivesAt: null }), Infinity);
  assert.equal(
    departedExpiry({ arrivesAt: 180_000, scheduled: true }),
    Infinity,
  );
});

test("a live prediction can become outdated while its departure is still far in the future", () => {
  const train = { arrivesAt: 900_000, updatedAt: 0 };
  assert.equal(predictionExpiry(train), 300_000);
  assert.equal(countdown(train, 299_999).nextChange, 300_000);
  assert.equal(countdown(train, 300_000).nextChange, 330_001);
  assert.equal(
    predictionExpiry({ arrivesAt: null, updatedAt: null }),
    Infinity,
  );
});
