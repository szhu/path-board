import type {
  GesturePhase,
  StationPreview,
  StationTarget,
} from "./station-gesture.ts";
import { constants } from "./constants.ts";
import { labelPlacement } from "./data/map.ts";
import { required } from "./invariants.ts";
import { mapTargets } from "./map-targets.ts";
import { mapTracks } from "./map-tracks.ts";
import {
  bindStationGesture,
  stationHitAt,
  updateStationPreview,
} from "./station-gesture.ts";
import {
  adjacentStations,
  setRangeLabel,
  stationGroups,
  stationNames,
} from "./stations.ts";

export function setupStationMap(options: {
  onDrop: (range: string[]) => void;
  onNeighbor: (code: string) => void;
  onStation: (code: string) => void;
}) {
  const dialog = required(
    document.querySelector<HTMLDialogElement>("#station-map"),
  );
  const main = required(document.querySelector("main"));
  const diagram = required(document.querySelector<HTMLElement>("#map-diagram"));
  const tracks = required(diagram.querySelector("svg"));
  const regions = required(dialog.querySelector<HTMLElement>(".map-regions"));
  for (const [region] of stationGroups) {
    const label = document.createElement("span");
    label.textContent = region;
    regions.append(label);
  }
  const status = required(document.querySelector<HTMLElement>("#map-status"));
  const buttons = new Map<
    string,
    { button: HTMLButtonElement; dot: HTMLSpanElement; label: HTMLSpanElement }
  >();
  const heading = required(dialog.querySelector("h2"));
  const idleTitle = "Choose a station";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");

  function setTitlePart(part: HTMLElement, value: string) {
    if (part.textContent === value) return;
    part.getAnimations().forEach((animation) => animation.cancel());
    part.textContent = value;
    if (value && !motion.matches)
      part.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: constants.interactionFeedbackMs,
      });
  }
  let selection: string[] = [];
  let preview: StationPreview | undefined;
  let pressedBackdrop = false;
  let returnFocus: HTMLElement | null;

  // Preserve: Allow me to tap outside the map selector to close.
  document.addEventListener(
    "pointerdown",
    (event) => {
      pressedBackdrop =
        dialog.open &&
        !dialog.contains(event.target instanceof Node ? event.target : null);
    },
    true,
  );

  document.addEventListener(
    "click",
    (event) => {
      if (
        pressedBackdrop &&
        dialog.open &&
        !dialog.contains(event.target instanceof Node ? event.target : null)
      ) {
        event.preventDefault();
        dialog.close();
      }
      pressedBackdrop = false;
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (dialog.open && event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  });

  function renderSelection() {
    // Preserve: As soon as I start making a selection, the previous selection
    // shouldn't be indicated anymore.
    const selected = preview ? preview.range : selection;
    const choices =
      preview && !preview.cancel
        ? adjacentStations(selected.at(-1)).filter(
            (code) => !selected.includes(code),
          )
        : [];
    for (const [code, { button }] of buttons) {
      button.toggleAttribute("data-selected", selected.includes(code));
      button.toggleAttribute(
        "data-contact",
        code === preview?.contact && !preview.cancel,
      );
      button.toggleAttribute("data-available", choices.includes(code));
    }
    // Preserve: Release to cancel cancels primary selection, so it should
    // replace the whole text.
    setRangeLabel(
      heading,
      preview && !preview.cancel ? selected : [],
      preview?.cancel ? "Release to cancel" : idleTitle,
      setTitlePart,
    );
  }

  function clearDrag() {
    preview = undefined;
    renderSelection();
  }

  function targetAt(event: PointerEvent): StationTarget {
    const x = event.clientX,
      y = event.clientY;
    const area = diagram.getBoundingClientRect();
    if (x < area.left || x > area.right || y < area.top || y > area.bottom)
      return { outside: true };
    const markup = new Map(
      [...buttons].map(([code, { dot, label }]) => {
        const text = document.createRange();
        text.selectNodeContents(label);
        return [
          code,
          [dot.getBoundingClientRect(), text.getBoundingClientRect()],
        ];
      }),
    );
    return { code: stationHitAt(x, y, markup) };
  }

  function handleDrag(event: PointerEvent, phase: GesturePhase) {
    if (!dialog.open) return;
    if (phase === "start") {
      const { code } = targetAt(event);
      if (!code) return false;
      preview = { cancel: false, contact: code, range: [code] };
      renderSelection();
      return true;
    }

    if (!preview) return;
    if (phase === "end") {
      clearDrag();
      return;
    }

    preview = updateStationPreview(preview, targetAt(event));
    if (phase === "drop") {
      const range = preview.range;
      const commit = !preview.cancel;
      if (commit) {
        // Preserve: Drag and let go needs to close the selector!
        renderSelection();
        dialog.close();
        options.onDrop(range);
      } else clearDrag();
    } else renderSelection();
  }

  bindStationGesture(diagram, handleDrag);
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    dialog.inert = true;
    main.inert = false;
    returnFocus?.focus({ preventScroll: true });
  });

  for (const { code, side, style } of mapTargets) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "map-station";
    button.dataset["side"] = side;
    button.dataset["station"] = code;
    const placement = labelPlacement[code];
    if (placement) button.dataset["label"] = placement;
    for (const [name, value] of Object.entries(style))
      button.style.setProperty(name, String(value));

    const dot = document.createElement("span");
    dot.className = "map-node";
    const label = document.createElement("span");
    label.className = "map-station-name";
    label.textContent = required(stationNames[code]);
    button.append(dot, label);

    // Pointer gestures are handled on the diagram; keyboard activation stays on
    // each button.
    button.addEventListener("click", (event) => {
      if (event.detail || ("pointerType" in event && event.pointerType)) return;
      dialog.close();
      options.onStation(code);
    });
    button.addEventListener("keydown", (event) => {
      if (
        event.key !== "Enter" ||
        !event.shiftKey ||
        !adjacentStations(selection[0]).includes(code)
      )
        return;
      event.preventDefault();
      if (!event.repeat) options.onNeighbor(code);
    });
    diagram.append(button);
    buttons.set(code, { button, dot, label });
  }

  function draw() {
    if (!dialog.open) return;
    const area = diagram.getBoundingClientRect();
    if (!area.width || !area.height) return;
    tracks.setAttribute("viewBox", "0 0 " + area.width + " " + area.height);
    tracks.replaceChildren(
      ...mapTracks(area.width, area.height).map((track) => {
        const { color, points } = track;
        const lane = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "polyline",
        );
        lane.setAttribute(
          "points",
          points.map((point) => point.join(",")).join(" "),
        );
        lane.setAttribute("stroke", color);
        return lane;
      }),
    );
  }

  new ResizeObserver(draw).observe(diagram);
  return {
    open() {
      if (dialog.open) return;
      clearDrag();
      returnFocus =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.inert = false;
      // Keep iOS status bar sampling outside the browser's modal top layer.
      dialog.show();
      main.inert = true;
      draw();
    },
    update(codes: string[]) {
      selection = codes;
      renderSelection();
      const neighbors = adjacentStations(codes[0]);
      for (const [id, { button }] of buttons) {
        if (neighbors.includes(id))
          button.setAttribute("aria-keyshortcuts", "Shift+Enter");
        else button.removeAttribute("aria-keyshortcuts");
        button.setAttribute("aria-pressed", String(codes.includes(id)));
        button.setAttribute("aria-label", required(stationNames[id]));
      }
      if (dialog.open)
        status.textContent =
          codes.map((code) => stationNames[code]).join(", ") + " selected.";
    },
  };
}
