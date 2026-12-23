import { constants } from "../constants.ts";
import { finite } from "../extends/typescript.ts";

export interface Departure {
  arrivesAt: number | null;
  color: string | null;
  line: string | undefined;
  name: string;
  scheduled?: boolean;
  target: string | null;
  tripId?: string;
  updatedAt?: number | null;
}

export interface ScheduledDeparture extends Departure {
  arrivesAt: number;
  color: string;
  line: string;
  scheduled: true;
  target: string;
  tripId: string;
}

export type DepartureStations = Partial<
  Record<string, { departures: Departure[] }>
>;

export interface DepartureFeed {
  checkedAt: number;
  stations: DepartureStations;
}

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

export function departedExpiry(train: Departure) {
  return !train.scheduled && finite(train.arrivesAt)
    ? train.arrivesAt + constants.predictionRelevanceMs
    : Infinity;
}

export function predictionExpiry(train: Departure) {
  return finite(train.updatedAt)
    ? train.updatedAt + constants.predictionRelevanceMs
    : Infinity;
}
