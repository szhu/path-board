import { constants } from "./constants.js";

function departureSortTime(train) {
  return train.name && train.color && Number.isFinite(train.arrivesAt)
    ? train.arrivesAt
    : Infinity;
}

export function compareDepartures(a, b) {
  const first = departureSortTime(a);
  const second = departureSortTime(b);
  return first === second ? 0 : first - second;
}

let nextRowKey = 0;

// Preserve: Use a simple deterministic algorithm to animate trains that are
// likely the same one over time.
export function matchTrainRows(previous, incoming) {
  const unused = new Set(previous);
  const matches = new Map();
  for (const tolerance of [0, constants.arrivalMatchToleranceMs]) {
    const candidates = new Map();
    const candidateCounts = new Map();
    for (const train of incoming) {
      if (matches.has(train)) continue;
      const possible = [...unused].filter((old) => {
        if (old.target !== train.target || old.color !== train.color)
          return false;
        if (old.arrivesAt === null || train.arrivesAt === null) {
          return (
            tolerance === 0 &&
            old.arrivesAt === train.arrivesAt &&
            (Boolean(train.name) || Boolean(train.target)) &&
            old.name === train.name
          );
        }
        return Math.abs(old.arrivesAt - train.arrivesAt) <= tolerance;
      });
      candidates.set(train, possible);
      for (const old of possible)
        candidateCounts.set(old, (candidateCounts.get(old) ?? 0) + 1);
    }
    for (const [train, possible] of candidates) {
      if (possible.length !== 1 || candidateCounts.get(possible[0]) !== 1)
        continue;
      matches.set(train, possible[0].rowKey);
      unused.delete(possible[0]);
    }
  }
  return incoming.map((train) => ({
    ...train,
    rowKey: matches.get(train) ?? ++nextRowKey,
  }));
}
