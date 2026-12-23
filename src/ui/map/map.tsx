import type { PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { StationPreview, StationTarget } from "./map-gesture.ts";
import { constants } from "../../constants.ts";
import { required } from "../../extends/typescript.ts";
import {
  adjacentStations,
  stationGroups,
  stationNames,
} from "../../transit/stations.ts";
import { labelPlacement } from "./map-geometry.ts";
import { mapTargets } from "./map-geometry.ts";
import { mapTracks } from "./map-geometry.ts";
import { stationHitAt, updateStationPreview } from "./map-gesture.ts";
import { RangeLabel } from "./station-picker.tsx";

function MapTracks() {
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<{ height: number; width: number }>();

  useLayoutEffect(() => {
    const diagram = svg.current?.parentElement;
    if (!diagram) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = diagram.getBoundingClientRect();
      if (width && height) setSize({ height, width });
    });
    observer.observe(diagram);
    return () => observer.disconnect();
  }, []);
  return (
    <svg
      ref={svg}
      aria-hidden="true"
      fill="none"
      strokeWidth="4"
      strokeLinecap="round"
      viewBox={size ? "0 0 " + size.width + " " + size.height : undefined}
    >
      {size &&
        mapTracks(size.width, size.height).map((track) => (
          <polyline
            key={track.key}
            stroke={track.color}
            points={track.points.map((point) => point.join(",")).join(" ")}
          />
        ))}
    </svg>
  );
}

function targetAt(event: ReactPointerEvent<HTMLDivElement>): StationTarget {
  const diagram = event.currentTarget;
  const x = event.clientX;
  const y = event.clientY;
  const area = diagram.getBoundingClientRect();
  if (x < area.left || x > area.right || y < area.top || y > area.bottom)
    return { outside: true };
  const markup = new Map(
    Array.from(
      diagram.querySelectorAll<HTMLElement>(".map-station"),
      (button) => {
        const dot = required(button.querySelector(".map-node"));
        const label = required(button.querySelector(".map-station-name"));
        const text = document.createRange();
        text.selectNodeContents(label);
        return [
          required(button.dataset["station"]),
          [dot.getBoundingClientRect(), text.getBoundingClientRect()],
        ];
      },
    ),
  );
  return { code: stationHitAt(x, y, markup) };
}

// Preserve: Keep drag previews, pointer capture and keyboard interaction local
// to the map; the committed station selection belongs to application state.
export function MapView(props: {
  destination?: boolean;
  onClose: () => void;
  onSelect: (codes: string[], animate: boolean) => void;
  open: boolean;
  selection: string[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pointer = useRef<number | undefined>(undefined);
  const [preview, setPreview] = useState<StationPreview>();
  const [status, setStatus] = useState("");

  useLayoutEffect(() => {
    const element = required(dialog.current);
    if (props.open && !element.open) {
      // Keep iOS status bar sampling outside the browser's modal top layer.
      element.show();
    } else if (!props.open && element.open) element.close();
  }, [props.open]);

  useEffect(() => {
    if (!props.open) return;
    const element = required(dialog.current);
    const controller = new AbortController();
    const { signal } = controller;
    let pressedBackdrop = false;

    function outside(event: Event) {
      return !element.contains(
        event.target instanceof Node ? event.target : null,
      );
    }
    // Preserve: Allow me to tap outside the map selector to close.
    document.addEventListener(
      "pointerdown",
      (event) => {
        pressedBackdrop = element.open && outside(event);
      },
      { capture: true, signal },
    );

    document.addEventListener(
      "click",
      (event) => {
        if (pressedBackdrop && element.open && outside(event)) {
          event.preventDefault();
          element.close();
        }
        pressedBackdrop = false;
      },
      { capture: true, signal },
    );

    document.addEventListener(
      "keydown",
      (event) => {
        if (element.open && event.key === "Escape") {
          event.preventDefault();
          element.close();
        }
      },
      { signal },
    );

    return () => controller.abort();
  }, [props.open]);

  function showPreview(value: StationPreview | undefined) {
    const parts = Array.from(required(heading.current).children);
    const old = parts.map((part) => part.textContent);
    flushSync(() => setPreview(value));
    parts.forEach((part, i) => {
      if (part.textContent === old[i]) return;
      part.getAnimations().forEach((animation) => animation.cancel());
      if (
        part.textContent &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        part.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: constants.interactionFeedbackMs,
        });
    });
  }

  function choose(codes: string[]) {
    const element = required(dialog.current);
    element.close();
    props.onSelect(codes, getComputedStyle(element).display === "none");
  }

  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (
      !dialog.current?.open ||
      event.button !== 0 ||
      !event.isPrimary ||
      pointer.current !== undefined
    )
      return;
    const { code } = targetAt(event);
    if (!code) return;
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    showPreview({ cancel: false, contact: code, range: [code] });
  }

  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (
      pointer.current !== event.pointerId ||
      !dialog.current?.open ||
      !preview
    )
      return;
    showPreview(updateStationPreview(preview, targetAt(event)));
  }

  function finish(event: ReactPointerEvent<HTMLDivElement>) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = undefined;
    if (!dialog.current?.open || !preview) return;
    if (event.type === "pointerup") {
      const next = updateStationPreview(preview, targetAt(event));
      if (!next.cancel) {
        // Preserve: Drag and let go needs to close the selector!
        showPreview(next);
        choose(next.range);
        return;
      }
    }
    showPreview(undefined);
  }

  // Preserve: As soon as I start making a selection, the previous selection
  // shouldn't be indicated anymore.
  const selected = preview ? preview.range : props.selection;
  const available =
    preview && !preview.cancel
      ? adjacentStations(selected.at(-1)).filter(
          (code) => !selected.includes(code),
        )
      : [];
  // Preserve: Release to cancel cancels primary selection, so it should replace
  // the whole text.
  const titleCodes = preview && !preview.cancel ? selected : [];
  const idle = preview?.cancel
    ? "Release to cancel"
    : props.destination
      ? "Choose destination"
      : "Choose a station";
  const neighbors = adjacentStations(props.selection[0]);
  return (
    <dialog
      ref={dialog}
      inert={!props.open}
      id="station-map"
      onClose={(event) => {
        if (!event.currentTarget.open) props.onClose();
      }}
      aria-modal="true"
      aria-labelledby="station-map-title"
    >
      <header className="map-heading">
        <h2
          ref={heading}
          id="station-map-title"
          className="station-range"
          title={
            titleCodes.length
              ? [
                  titleCodes[0],
                  ...(titleCodes.length > 1 ? [titleCodes.at(-1)] : []),
                ]
                  .map((code) => stationNames[code ?? ""])
                  .join(" – ")
              : idle
          }
        >
          <RangeLabel codes={titleCodes} idle={idle} />
        </h2>
        <form method="dialog">
          <button
            type="submit"
            className="map-close"
            aria-label="Close station map"
          >
            ×
          </button>
        </form>
      </header>
      <p id="map-drag-hint" className="map-drag-hint">
        Drag to select multiple
      </p>
      <div className="map-regions" aria-hidden="true">
        {stationGroups.map(([region]) => (
          <span key={region}>{region}</span>
        ))}
      </div>
      <div
        id="map-diagram"
        className="map-diagram"
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      >
        <MapTracks />
        {/* Pointer gestures are handled on the diagram; keyboard activation stays on
            each button. */}
        {mapTargets.map((target) => (
          <button
            key={target.code}
            type="button"
            className="map-station"
            data-side={target.side}
            data-station={target.code}
            data-label={labelPlacement[target.code]}
            data-selected={selected.includes(target.code) ? "" : undefined}
            data-contact={
              preview && !preview.cancel && preview.contact === target.code
                ? ""
                : undefined
            }
            data-available={available.includes(target.code) ? "" : undefined}
            aria-keyshortcuts={
              neighbors.includes(target.code) ? "Shift+Enter" : undefined
            }
            aria-pressed={props.selection.includes(target.code)}
            aria-label={stationNames[target.code]}
            style={target.style}
            onClick={(event) => {
              if (
                event.detail ||
                ("pointerType" in event.nativeEvent &&
                  event.nativeEvent.pointerType)
              )
                return;
              choose([target.code]);
            }}
            onKeyDown={(event) => {
              if (
                event.key !== "Enter" ||
                !event.shiftKey ||
                !neighbors.includes(target.code)
              )
                return;
              event.preventDefault();
              if (!event.repeat) {
                const first = props.selection[0];
                if (!first) return;
                const next =
                  props.selection.length === 2 &&
                  props.selection[1] === target.code
                    ? [first]
                    : [first, target.code];
                setStatus(
                  next.map((code) => stationNames[code]).join(", ") +
                    " selected.",
                );
                props.onSelect(next, false);
              }
            }}
          >
            <span className="map-node" />
            <span className="map-station-name">
              {stationNames[target.code]}
            </span>
          </button>
        ))}
      </div>
      <p id="map-status" className="sr-only" role="status">
        {status}
      </p>
    </dialog>
  );
}
