import type { RefObject } from "react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { constants } from "../../constants.ts";
import { stationNames } from "../../transit/stations.ts";

export function RangeLabel(props: { codes: string[]; idle?: string }) {
  const idle = props.idle === undefined ? "Choose a station" : props.idle;
  // Preserve: Separate stations with an en dash like a range, and only show the
  // ends of the range.
  const first = stationNames[props.codes[0] ?? ""] ?? idle;
  const range = props.codes.length > 1;
  const last = range ? stationNames[props.codes.at(-1) ?? ""] : "";
  return (
    <>
      <span>{first}</span>
      <span hidden={!range}>{range ? " – " : ""}</span>
      <span hidden={!last}>{last}</span>
    </>
  );
}

export type RouteSide = "from" | "to";

function ClearIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="m18 6-12 12M6 6l12 12" />
    </svg>
  );
}

function RouteField(props: {
  codes: string[];
  directionLabel?: string;
  onOpen: () => void;
  side: RouteSide;
  swapped: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  valueRef: RefObject<HTMLSpanElement | null>;
}) {
  const { triggerRef, valueRef } = props;
  const from = props.side === "from";
  return (
    <button
      type="button"
      id={from ? "primary" : "destination-picker"}
      ref={triggerRef}
      onClick={props.onOpen}
      className="route-field"
      aria-haspopup="dialog"
      aria-controls="station-map"
    >
      <span className="route-field-label">{from ? "From" : "To"}</span>
      <span
        className="station-range route-value"
        id={from ? "primary-name" : undefined}
        ref={valueRef}
        data-route-value={props.swapped ? (from ? "to" : "from") : props.side}
        data-empty={
          !from && !props.codes.length && !props.directionLabel ? "" : undefined
        }
      >
        {props.directionLabel ? (
          <span>{props.directionLabel}</span>
        ) : (
          <RangeLabel
            codes={props.codes}
            idle={from ? "Choose a station" : "Any station"}
          />
        )}
      </span>
    </button>
  );
}

function RouteClear(props: {
  active: boolean;
  onClear: () => void;
  side: RouteSide;
}) {
  return (
    <button
      type="button"
      className={"route-clear route-clear-" + props.side}
      aria-label={props.side === "from" ? "Clear From" : "Clear To"}
      onClick={props.onClear}
      disabled={!props.active}
    >
      {props.active && <ClearIcon />}
    </button>
  );
}

export function StationPicker(props: {
  destination: string[];
  destinationRef: RefObject<HTMLButtonElement | null>;
  directionLabel: string;
  onClear: (side: RouteSide) => void;
  onOpen: (side: RouteSide) => void;
  onSwap: () => boolean;
  selection: string[];
  swapped: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { destinationRef, triggerRef } = props;
  const fromValue = useRef<HTMLSpanElement>(null);
  const toValue = useRef<HTMLSpanElement>(null);
  // Preserve: Only show the swap button when both From and To have stations
  // selected.
  const canSwap = props.selection.length > 0 && props.destination.length > 0;

  function swap() {
    const from = fromValue.current;
    const to = toValue.current;
    const first = from?.getBoundingClientRect();
    const second = to?.getBoundingClientRect();
    if (props.onSwap()) return;
    if (!from || !to || !first || !second) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const [value, old] of [
      [from, second],
      [to, first],
    ] as const) {
      value.getAnimations().forEach((animation) => animation.cancel());
      const now = value.getBoundingClientRect();
      value.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              {
                transform: `translate(${old.left - now.left}px, ${old.top - now.top}px)`,
              },
              { transform: "none" },
            ],
        { duration: constants.interactionFeedbackMs, easing: "ease-out" },
      );
    }
  }
  return (
    <div className="route-picker">
      <RouteField
        codes={props.selection}
        onOpen={() => props.onOpen("from")}
        side="from"
        swapped={props.swapped}
        triggerRef={triggerRef}
        valueRef={fromValue}
      />
      <RouteField
        codes={props.destination}
        directionLabel={props.directionLabel}
        onOpen={() => props.onOpen("to")}
        side="to"
        swapped={props.swapped}
        triggerRef={destinationRef}
        valueRef={toValue}
      />
      <button
        type="button"
        className="route-swap"
        aria-label="Swap from and to"
        onClick={swap}
        hidden={!canSwap}
      >
        <span>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m3 8 4-4 4 4M7 4v16m6-4 4 4 4-4m-4 4V4" />
          </svg>
        </span>
      </button>
      <RouteClear
        side="from"
        active={!!props.selection.length}
        onClear={() => props.onClear("from")}
      />
      <RouteClear
        side="to"
        active={!!props.destination.length || !!props.directionLabel}
        onClear={() => props.onClear("to")}
      />
    </div>
  );
}

export function useStationPicker(beforeOpen: () => void) {
  const [map, setMap] = useState({
    open: false,
    session: 0,
    side: "from" as RouteSide,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const destinationRef = useRef<HTMLButtonElement>(null);

  // Preserve: Open and close the modal without waiting for animations or the
  // status bar.
  function openMap(side: RouteSide) {
    beforeOpen();
    setMap((previous) => ({ open: true, session: previous.session + 1, side }));
  }

  function closeMap() {
    flushSync(() => setMap((previous) => ({ ...previous, open: false })));
    (map.side === "from" ? triggerRef : destinationRef).current?.focus({
      preventScroll: true,
    });
  }

  return { closeMap, destinationRef, map, openMap, triggerRef };
}
