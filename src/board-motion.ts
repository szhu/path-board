import type { AppModel } from "./app-model.ts";
import type { Departure } from "./departure-types.ts";
import { constants } from "./constants.ts";
import { required } from "./invariants.ts";
import { rowOrderChanged } from "./train-rows.ts";

interface RenderedBoard {
  list: HTMLElement;
  unit: HTMLElement;
}
// Ignore subpixel changes in row position or board height. Reviewed 2026-12.
const minAnimationMovementPx = 1;

export const rowMotion = {
  duration: constants.boardAnimationMs,
  easing: "ease-in-out",
};

function animateTrainRows(
  board: RenderedBoard,
  rows: HTMLElement[],
  before: Map<string, number>,
  oldHeight: number,
  previousFilterKeys: Set<string> | null,
) {
  const unit = board.unit.getBoundingClientRect();
  const top = board.list.getBoundingClientRect().top;
  const firstTrailing = previousFilterKeys
    ? rows.findLastIndex((row) => before.has(required(row.dataset["rowKey"]))) +
      1
    : rows.length;
  const trailing = rows
    .slice(firstTrailing)
    .find((row) => previousFilterKeys?.has(required(row.dataset["rowKey"])))
    ?.getBoundingClientRect();
  // Preserve: The later ones should slide in from the bottom, clipped by the
  // board.

  // Keep the entering tail together below the old clipping edge.
  const trailingOffset = trailing
    ? Math.max(
        trailing.height,
        unit.top + oldHeight - board.unit.clientTop - trailing.top,
      )
    : 0;

  for (const [index, row] of rows.entries()) {
    if (!row.getClientRects().length) continue;
    const oldTop = before.get(required(row.dataset["rowKey"]));
    const slidesFromBottom =
      index >= firstTrailing &&
      previousFilterKeys?.has(required(row.dataset["rowKey"]));
    if (oldTop === undefined && !slidesFromBottom) {
      row.animate(
        previousFilterKeys && index < firstTrailing
          ? [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0)" }]
          : [{ opacity: 0 }, { opacity: getComputedStyle(row).opacity }],
        rowMotion,
      );
      continue;
    }

    const offset =
      oldTop === undefined
        ? trailingOffset
        : oldTop - (row.getBoundingClientRect().top - top);
    if (Math.abs(offset) >= minAnimationMovementPx)
      row.animate(
        [{ transform: "translateY(" + offset + "px)" }, { transform: "none" }],
        rowMotion,
      );
  }

  const height = board.unit.getBoundingClientRect().height;
  if (Math.abs(oldHeight - height) >= minAnimationMovementPx) {
    board.unit.animate(
      [{ height: oldHeight + "px" }, { height: height + "px" }],
      rowMotion,
    );
  }
}

function renderedBoard(
  main: HTMLElement,
  code: string,
): RenderedBoard | undefined {
  const mount = main.querySelector(
    '[data-station-board="' + CSS.escape(code) + '"]',
  );
  if (!mount) return;
  return {
    list: required(mount.querySelector<HTMLElement>(".departures")),
    unit: required(mount.querySelector<HTMLElement>(".unit")),
  };
}

export function captureBoards(
  main: HTMLElement,
  model: AppModel,
  animateAllowed: boolean,
) {
  const eligible =
    document.documentElement.classList.contains("ready") &&
    !document.hidden &&
    animateAllowed;
  return model.input.selection.flatMap((code) => {
    const dom = renderedBoard(main, code);
    if (!dom) return [];
    const before = new Map<string, number>();
    const top = dom.list.getBoundingClientRect().top;
    if (eligible)
      for (const row of dom.list.querySelectorAll<HTMLElement>(".train"))
        if (row.getClientRects().length)
          before.set(
            required(row.dataset["rowKey"]),
            row.getBoundingClientRect().top - top,
          );
    const focus = document.activeElement?.closest<HTMLElement>(".train");
    return [
      {
        before,
        code,
        eligible,
        focusedName:
          focus && dom.list.contains(focus)
            ? focus.dataset["rowKey"]
            : undefined,
        oldHeight: dom.unit.getBoundingClientRect().height,
        previous:
          model.boards.find((board) => board.code === code)?.departures ?? [],
      },
    ];
  });
}

export function finishBoards(
  main: HTMLElement,
  snapshots: ReturnType<typeof captureBoards>,
  model: AppModel,
  matchesPreviousFilter?: (train: Departure) => boolean,
) {
  for (const snapshot of snapshots) {
    const current = renderedBoard(main, snapshot.code);
    const projection = model.boards.find(
      (board) => board.code === snapshot.code,
    );
    if (!current || !projection) continue;
    const elements = [...current.list.querySelectorAll<HTMLElement>(".train")];
    if (snapshot.focusedName)
      elements
        .find((row) => row.dataset["rowKey"] === snapshot.focusedName)
        ?.querySelector<HTMLElement>(".destination[data-target]")
        ?.focus({ preventScroll: true });
    if (
      snapshot.eligible &&
      rowOrderChanged(snapshot.previous, projection.departures)
    ) {
      for (const animation of current.unit.getAnimations()) animation.cancel();
      // Preserve: Only render outside of the window the ones that pass the
      // current filter criteria. Otherwise when clearing a filter some rows
      // slide from the bottom when they should just appear.
      const previousFilterKeys = matchesPreviousFilter
        ? new Set(
            projection.trains
              .filter((row) => matchesPreviousFilter(row.train))
              .map((row) => row.rowKey),
          )
        : null;
      animateTrainRows(
        current,
        elements,
        snapshot.before,
        snapshot.oldHeight,
        previousFilterKeys,
      );
    }
  }
}
