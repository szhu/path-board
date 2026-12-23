import type { RefObject } from "react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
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

export function StationPicker(props: {
  onOpen: () => void;
  selection: string[];
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { triggerRef } = props;
  return (
    <div className="picker">
      <span id="station-label" className="picker-label">
        Station
      </span>
      <button
        type="button"
        id="primary"
        ref={triggerRef}
        onClick={props.onOpen}
        className="map-trigger"
        aria-haspopup="dialog"
        aria-controls="station-map"
        aria-labelledby="station-label primary-name"
      >
        <span
          id="primary-name"
          className="station-range"
          title={
            props.selection.length
              ? [
                  props.selection[0],
                  ...(props.selection.length > 1
                    ? [props.selection.at(-1)]
                    : []),
                ]
                  .map((code) => stationNames[code ?? ""])
                  .join(" – ")
              : "Choose a station"
          }
        >
          <RangeLabel codes={props.selection} />
        </span>
      </button>
    </div>
  );
}

export function useStationPicker(beforeOpen: () => void) {
  const [map, setMap] = useState({ open: false, session: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Preserve: Open and close the modal without waiting for animations or the
  // status bar.
  function openMap() {
    beforeOpen();
    setMap((previous) => ({ open: true, session: previous.session + 1 }));
  }

  function closeMap() {
    flushSync(() => setMap((previous) => ({ ...previous, open: false })));
    triggerRef.current?.focus({ preventScroll: true });
  }

  return { closeMap, map, openMap, triggerRef };
}
