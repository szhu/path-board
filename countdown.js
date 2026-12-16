import { constants } from "./constants.js";

export function departedExpiry(train) {
  return !train.scheduled && Number.isFinite(train.arrivesAt)
    ? train.arrivesAt + constants.predictionRelevanceMs
    : Infinity;
}

export function predictionExpiry(train) {
  return Number.isFinite(train.updatedAt)
    ? train.updatedAt + constants.predictionRelevanceMs
    : Infinity;
}

export function countdown(train, now) {
  const arrival = train.arrivesAt;
  const freshnessExpiry = predictionExpiry(train);
  const freshnessChange = now < freshnessExpiry ? freshnessExpiry : Infinity;
  if (!Number.isFinite(arrival))
    return { departed: false, minutes: null, nextChange: freshnessChange };
  const minutes = Math.max(0, Math.round((arrival - now) / 60_000));
  const departed = !train.scheduled && arrival < now;
  // Rounding and the departure cutoff both change strictly after their
  // boundary.
  const boundary = minutes ? arrival - (minutes - 0.5) * 60_000 : arrival;
  const expiry = departedExpiry(train);
  const nextChange =
    arrival < now
      ? now < expiry
        ? expiry
        : Infinity
      : Math.floor(boundary) + 1;
  return {
    departed,
    minutes,
    nextChange: Math.min(nextChange, freshnessChange),
  };
}
