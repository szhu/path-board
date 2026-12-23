import { constants } from "./constants.ts";
import { required } from "./invariants.ts";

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

export function animateTrainRows(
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
