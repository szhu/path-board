import type { Departure } from "../../transit/departures.ts";
import { finite } from "../../extends/typescript.ts";
import { departedExpiry, predictionExpiry } from "../../transit/departures.ts";

export function countdown(train: Departure, now: number) {
  const arrival = train.arrivesAt;
  const freshnessExpiry = predictionExpiry(train);
  const freshnessChange = now < freshnessExpiry ? freshnessExpiry : Infinity;
  if (!finite(arrival))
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
