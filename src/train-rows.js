import { constants } from "./constants.js";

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
      const possible = [...unused].filter(
        (old) =>
          old.target === train.target &&
          old.color === train.color &&
          Math.abs(old.arrivesAt - train.arrivesAt) <= tolerance,
      );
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
