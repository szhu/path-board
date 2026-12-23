import type { Departure, KeyedDeparture } from "./departure-types.ts";
import { constants } from "./constants.ts";
import { finite } from "./invariants.ts";

function departureSortTime(train: Departure) {
  return train.name && train.color && finite(train.arrivesAt)
    ? train.arrivesAt
    : Infinity;
}

export function compareDepartures(a: Departure, b: Departure) {
  const first = departureSortTime(a);
  const second = departureSortTime(b);
  return first === second ? 0 : first - second;
}

// Preserve: Use a simple deterministic algorithm to animate trains that are
// likely the same one over time.
export function matchTrainRows(
  previous: KeyedDeparture[],
  incoming: Departure[],
): KeyedDeparture[] {
  let nextRowKey = previous.reduce(
    (max, train) => Math.max(max, train.rowKey),
    0,
  );
  const used = new Set<KeyedDeparture>();
  const matches = new Map<Departure, number>();
  function match(old: KeyedDeparture, train: Departure) {
    used.add(old);
    matches.set(train, old.rowKey);
  }

  // Only timetable rows have authoritative trip IDs.
  for (const train of incoming) {
    if (!train.scheduled || !train.tripId) continue;
    const old = previous.find(
      (old) => !used.has(old) && old.scheduled && old.tripId === train.tripId,
    );
    if (old) match(old, train);
  }

  const pairs = [];
  for (const old of previous) {
    if (used.has(old)) continue;
    for (const train of incoming) {
      if (matches.has(train)) continue;
      if (
        old.target !== train.target ||
        (old.line && train.line
          ? old.line !== train.line
          : old.color !== train.color) ||
        !finite(old.arrivesAt) ||
        !finite(train.arrivesAt)
      )
        continue;
      const difference = Math.abs(old.arrivesAt - train.arrivesAt);
      if (difference <= constants.arrivalMatchToleranceMs)
        pairs.push({ difference, old, train });
    }
  }

  pairs.sort((a, b) => a.difference - b.difference);
  for (const { old, train } of pairs) {
    if (used.has(old) || matches.has(train)) continue;
    match(old, train);
  }

  return incoming.map((train) => ({
    ...train,
    rowKey: matches.get(train) ?? ++nextRowKey,
  }));
}

export function rowOrderChanged(
  previous: KeyedDeparture[],
  incoming: KeyedDeparture[],
) {
  return (
    previous.length !== incoming.length ||
    previous.some((row, index) => row.rowKey !== incoming[index]?.rowKey)
  );
}

export function predictionDisclaimer(
  rows: { train: Departure; unconfirmed: boolean }[],
) {
  const scheduled = rows.some((row) => row.unconfirmed && row.train.scheduled);
  const live = rows.some((row) => row.unconfirmed && !row.train.scheduled);
  const notes = [];
  if (scheduled)
    notes.push(
      "Some lines have no recent predictions matching the schedule. Their scheduled departures are dimmed.",
    );
  if (live)
    notes.push(
      "Old live predictions are " + (scheduled ? "also " : "") + "dimmed.",
    );
  return notes.join(" ");
}
