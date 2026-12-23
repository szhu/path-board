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

export type KeyedDeparture = Departure & { rowKey: number };

export type DepartureStations = Partial<
  Record<string, { departures: Departure[] }>
>;

export interface DepartureFeed {
  checkedAt: number;
  stations: DepartureStations;
}
