import type { PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import type { AppInput } from "./app-model.ts";
import { clockFormat } from "./board-format.ts";
import { constants } from "./constants.ts";

function inside(event: PointerEvent<HTMLButtonElement>) {
  const { left, right, top, bottom } =
    event.currentTarget.getBoundingClientRect();
  return (
    event.clientX >= left &&
    event.clientX < right &&
    event.clientY >= top &&
    event.clientY < bottom
  );
}

// Preserve: The parent only needs to know when refresh or reload is requested.
// The button itself owns how those interactions work.
export function RefreshButton(props: {
  input: Pick<AppInput, "data" | "failed" | "refreshing" | "reloading">;
  onRefresh: () => void;
  onReload: () => void;
}) {
  const press = useRef<
    | { id: number; inside: boolean; timer: ReturnType<typeof setTimeout> }
    | undefined
  >(undefined);
  const [feedback, setFeedback] = useState<"inside" | "outside">();

  useEffect(
    () => () => {
      if (press.current) clearTimeout(press.current.timer);
    },
    [],
  );

  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (
      props.input.reloading ||
      press.current ||
      !event.isPrimary ||
      event.button !== 0
    )
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setFeedback("inside");
    press.current = {
      id: event.pointerId,
      inside: true,
      // Preserve: If we miss the deadline because our finger is out, that’s our
      // only chance until the next press.
      timer: setTimeout(() => {
        if (press.current?.inside) props.onReload();
      }, constants.longPressMs),
    };
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId !== press.current?.id) return;
    press.current.inside = inside(event);
    setFeedback(press.current.inside ? "inside" : "outside");
  }

  // Preserve: Whether the press happens should be based on whether the finger
  // is inside the button when leaving. Also the button state should reflect
  // that.
  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId !== press.current?.id) return;
    clearTimeout(press.current.timer);
    press.current = undefined;
    setFeedback(undefined);
    if (event.type === "pointerup" && inside(event) && !props.input.reloading)
      props.onRefresh();
  }

  // Preserve: Omit the time when we couldn’t refresh so that the layout
  // definitely accommodates it.
  const live = !props.input.failed && Boolean(props.input.data);
  const clock = props.input.data?.checkedAt;
  return (
    <button
      className="refresh"
      type="button"
      aria-label="Refresh departures"
      aria-description="Press and hold to reload the page"
      title="Refresh departures. Hold to reload the page."
      aria-busy={props.input.refreshing || props.input.reloading || undefined}
      data-state={live ? "live" : "other"}
      data-pointer-press={feedback}
      onClick={(event) => {
        // Pointer activation is handled above; keyboard and assistive clicks
        // remain native.
        if (
          !event.detail &&
          !(
            "pointerType" in event.nativeEvent && event.nativeEvent.pointerType
          ) &&
          !props.input.reloading
        )
          props.onRefresh();
      }}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    >
      <span className="refresh-status">
        <span id="feed-status" role="status">
          {props.input.failed
            ? "Couldn’t refresh"
            : props.input.data
              ? "Live"
              : "Connecting"}
        </span>
        <time
          id="clock"
          title="Last successful departure feed retrieval, Eastern time"
          hidden={!live}
          dateTime={
            clock === undefined ? undefined : new Date(clock).toISOString()
          }
        >
          {clock === undefined ? "" : clockFormat.format(clock) + " ET"}
        </time>
      </span>
      <span className="refresh-icon" aria-hidden="true">
        ↻
      </span>
    </button>
  );
}
