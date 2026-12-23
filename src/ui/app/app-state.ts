import type { QueryState } from "../../queries/client.ts";
import type { BoardState } from "../boards/board-state.ts";
import type { Filter } from "../boards/filter.ts";
import { alertTargets } from "../../transit/alerts.ts";
import { corroboratedLines } from "../../transit/timetable.ts";
import { createBoardState } from "../boards/board-state.ts";
import { matchesFilter } from "../boards/filter.ts";
import { predictionDisclaimer } from "../boards/train-rows.ts";

export interface AppInput extends QueryState {
  filter: Filter;
  openAlerts: boolean;
  reloading: boolean;
  selection: string[];
}

export function emptyInput(now: number): AppInput {
  return {
    alerts: undefined,
    alertsFailed: false,
    data: undefined,
    failed: false,
    filter: { kind: "any" },
    now,
    openAlerts: false,
    refreshing: false,
    reloading: false,
    selection: [],
    timetable: undefined,
  };
}

export type AppState = ReturnType<typeof createAppState>;

export function createAppState(input: AppInput, previous: BoardState[] = []) {
  const targets = alertTargets(input.alerts ?? []);
  const healthyLines = corroboratedLines(
    input.data?.stations,
    input.timetable,
    input.now,
  );
  const boards = input.selection.map((code) => {
    const old = previous.find((board) => board.code === code);
    return createBoardState({
      alertLines: targets.lines,
      code,
      data: input.data,
      failed: input.failed,
      filterActive: input.filter.kind !== "any",
      healthyLines,
      matchesFilter: (train) => matchesFilter(input.filter, train, code),
      now: input.now,
      previous: old?.departures ?? [],
      previousSignature: old?.mergedSignature,
      timetable: input.timetable,
    });
  });
  return {
    boards,
    input,
    nextChangeAt: Math.min(
      ...healthyLines.values(),
      ...boards.map((board) => board.nextChangeAt),
    ),
    predictionNote: predictionDisclaimer(
      boards.flatMap((board) => board.trains),
    ),
    targets,
  };
}

export function reduceAppState(
  state: AppState,
  patch: Partial<AppInput>,
): AppState {
  return createAppState({ ...state.input, ...patch }, state.boards);
}
