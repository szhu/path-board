import type { RefObject } from "react";
import { useLayoutEffect, useRef } from "react";
import type { Departure } from "../../transit/departures.ts";
import type { BoardState } from "./board-state.ts";
import { constants } from "../../constants.ts";
import { required } from "../../extends/typescript.ts";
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

  // Heading slots collapse in layout, so target their final size even while
  // their CSS transitions are still running.
  let height = board.unit.getBoundingClientRect().height;
  const hiddenDirections = board.list.hasAttribute("data-hide-directions");
  for (const slot of board.list.querySelectorAll<HTMLElement>(
    ".direction-heading-slot",
  )) {
    if (!slot.getClientRects().length) continue;
    const targetHeight = hiddenDirections
      ? 0
      : required(slot.firstElementChild).scrollHeight;
    height += targetHeight - slot.getBoundingClientRect().height;
  }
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

function captureBoards(
  main: HTMLElement,
  boards: BoardState[],
  animateAllowed: boolean,
) {
  const eligible =
    document.documentElement.classList.contains("ready") &&
    !document.hidden &&
    animateAllowed;
  return boards.flatMap((board) => {
    const { code, departures } = board;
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
        hideDirections: dom.list.hasAttribute("data-hide-directions"),
        oldHeight: dom.unit.getBoundingClientRect().height,
        previous: departures,
      },
    ];
  });
}

function finishBoards(
  main: HTMLElement,
  snapshots: ReturnType<typeof captureBoards>,
  boards: BoardState[],
  matchesPreviousFilter?: (train: Departure, station: string) => boolean,
) {
  for (const snapshot of snapshots) {
    const current = renderedBoard(main, snapshot.code);
    const projection = boards.find((board) => board.code === snapshot.code);
    if (!current || !projection) continue;
    const elements = [...current.list.querySelectorAll<HTMLElement>(".train")];
    if (snapshot.focusedName)
      elements
        .find((row) => row.dataset["rowKey"] === snapshot.focusedName)
        ?.querySelector<HTMLElement>(".destination[data-target]")
        ?.focus({ preventScroll: true });
    if (
      snapshot.eligible &&
      (rowOrderChanged(snapshot.previous, projection.departures) ||
        snapshot.hideDirections !==
          current.list.hasAttribute("data-hide-directions"))
    ) {
      for (const animation of current.unit.getAnimations()) animation.cancel();
      // Preserve: Only render outside of the window the ones that pass the
      // current filter criteria. Otherwise when clearing a filter some rows
      // slide from the bottom when they should just appear.
      const previousFilterKeys = matchesPreviousFilter
        ? new Set(
            projection.trains
              .filter((row) => matchesPreviousFilter(row.train, row.station))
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

export function useBoardMotion(
  mainRef: RefObject<HTMLElement | null>,
  boards: BoardState[],
) {
  const pending = useRef<
    | {
        previousFilter?: (train: Departure, station: string) => boolean;
        snapshots: ReturnType<typeof captureBoards>;
      }
    | undefined
  >(undefined);

  useLayoutEffect(() => {
    const motion = pending.current;
    pending.current = undefined;
    if (motion)
      finishBoards(
        required(mainRef.current),
        motion.snapshots,
        boards,
        motion.previousFilter,
      );
  }, [boards, mainRef]);

  return function beforeBoardUpdate(
    animateAllowed: boolean,
    previousFilter?: (train: Departure, station: string) => boolean,
  ) {
    if (!pending.current)
      pending.current = {
        previousFilter,
        snapshots: captureBoards(
          required(mainRef.current),
          boards,
          animateAllowed,
        ),
      };
    else if (previousFilter) pending.current.previousFilter = previousFilter;
  };
}

export function createBoardTransition() {
  let boardTransition: ViewTransition | undefined;
  function run(update: () => void, animate: boolean, swap = false) {
    if (
      Reflect.has(document, "startViewTransition") &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      animate
    ) {
      document.documentElement.toggleAttribute("data-route-swap", swap);
      const transition = document.startViewTransition(update);
      boardTransition = transition;
      function clear() {
        if (boardTransition === transition) {
          boardTransition = undefined;
          document.documentElement.removeAttribute("data-route-swap");
        }
      }
      void transition.finished.then(clear, clear);
    } else update();
  }

  return {
    canAnimate: () =>
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      !boardTransition,
    run,
    skip() {
      boardTransition?.skipTransition();
    },
  };
}
