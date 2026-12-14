import { constants } from "./constants.js";
import {
  columnSides,
  columns,
  edgeLaneEnds,
  labelPlacement,
  layout,
  mapColors,
  mapEdgePoints,
} from "./data/map.js";
import {
  adjacentStations,
  extendStationRange,
  lines,
  routeEdges,
  setRangeLabel,
  stationGroups,
  stationNames,
} from "./stations.js";

function routeSegments() {
  const segments = new Map();
  for (const [id, color] of mapColors) {
    const route = lines.find((line) => line.scheduleId === id).stops;
    for (const edge of routeEdges(route)) {
      const key = edge.join("/");
      if (!segments.has(key)) segments.set(key, []);
      segments.get(key).push(color);
    }
  }
  return segments;
}

function lanePoints(points, startOffset, endOffset) {
  return points.map(([x, y], i) => {
    const [ax, ay] = points[Math.max(i - 1, 0)],
      [bx, by] = points[Math.min(i + 1, points.length - 1)];
    const length = Math.hypot(bx - ax, by - ay);
    const offset =
      startOffset + ((endOffset - startOffset) * i) / (points.length - 1);
    return [
      x + ((ay - by) * offset) / length,
      y + ((bx - ax) * offset) / length,
    ];
  });
}

function distanceToBox(x, y, { left, right, top, bottom }) {
  return Math.hypot(
    Math.max(left - x, 0, x - right),
    Math.max(top - y, 0, y - bottom),
  );
}

// Preserve: Directly inside the bounding box of the visible markup counts. If
// within 30px, is it more than twice as close to the closest bounding box of
// the selected one versus the second closest one?
export function stationHitAt(x, y, markup) {
  const [closest, second] = [...markup]
    .map(([code, boxes]) => ({
      code,
      distance: Math.min(...boxes.map((box) => distanceToBox(x, y, box))),
    }))
    .sort((a, b) => a.distance - b.distance);
  if (
    closest &&
    closest.distance <= constants.mapHitRadiusPx &&
    closest.distance * constants.mapHitDistanceRatio <
      (second?.distance ?? Infinity)
  )
    return closest.code;
}

export function bindStationGesture(diagram, onGesture) {
  let pointerId;

  diagram.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || pointerId !== undefined)
      return;
    if (!onGesture(event, "start")) return;
    pointerId = event.pointerId;
    diagram.setPointerCapture(pointerId);
  });
  diagram.addEventListener("pointermove", (event) => {
    if (pointerId === event.pointerId) onGesture(event, "move");
  });
  function finish(event) {
    if (pointerId !== event.pointerId) return;
    pointerId = undefined;
    onGesture(event, event.type === "pointerup" ? "drop" : "end");
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    diagram.addEventListener(type, finish);
  }
  diagram.addEventListener("contextmenu", (event) => event.preventDefault());
}

export function setupStationMap({ onStation, onNeighbor, onDrop }) {
  const dialog = document.querySelector("#station-map");
  const main = document.querySelector("main");
  const diagram = document.querySelector("#map-diagram");
  const canvas = diagram.querySelector("canvas");
  const regions = dialog.querySelector(".map-regions");
  for (const [region] of stationGroups) {
    const label = document.createElement("span");
    label.textContent = region;
    regions.append(label);
  }
  const status = document.querySelector("#map-status");
  const buttons = new Map();
  const segments = routeSegments();
  const heading = dialog.querySelector("h2");
  const idleTitle = "Choose a station";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");

  function setTitlePart(part, value) {
    if (part.textContent === value) return;
    part.getAnimations().forEach((animation) => animation.cancel());
    part.textContent = value;
    if (value && !motion.matches)
      part.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: constants.interactionFeedbackMs,
      });
  }
  let selection = [];
  let preview;
  let pressedBackdrop = false;
  let returnFocus;

  // Preserve: Allow me to tap outside the map selector to close.
  document.addEventListener(
    "pointerdown",
    (event) => {
      pressedBackdrop = dialog.open && !dialog.contains(event.target);
    },
    true,
  );
  document.addEventListener(
    "click",
    (event) => {
      if (pressedBackdrop && dialog.open && !dialog.contains(event.target)) {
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

  function targetAt(event) {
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

  function handleDrag(event, phase) {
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
    const target = targetAt(event);
    if (target.code) {
      const next = extendStationRange(preview.range, target.code);
      preview.cancel = !next;
      if (next) {
        preview.range = next;
        preview.contact = target.code;
      }
    } else if (target.outside) preview.cancel = true;
    else preview.cancel = false;
    if (phase === "drop") {
      const range = preview.range;
      const commit = !preview.cancel;
      if (commit) {
        // Preserve: Drag and let go needs to close the selector!
        renderSelection();
        dialog.close();
        onDrop(range);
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

  // Divide each row at the midpoints between dots so adjoining targets never
  // overlap.
  for (const [code, row, side] of layout) {
    const x = columns[side];
    const rowColumns = layout
      .filter(([, r]) => Math.abs(r - row) < 1)
      .map(([, , col]) => columns[col]);
    const leftLimit = side === "east" ? x - 12 : 0;
    const rightLimit = side === "east" || side === "middle" ? 100 : x + 12;
    const left = Math.max(
      leftLimit,
      ...rowColumns.filter((v) => v < x).map((v) => (v + x) / 2),
    );
    const right = Math.min(
      rightLimit,
      ...rowColumns.filter((v) => v > x).map((v) => (v + x) / 2),
    );
    const button = document.createElement("button");
    button.type = "button";
    button.className = "map-station";
    button.dataset.side = columnSides[side] ?? side;
    button.dataset.station = code;
    if (labelPlacement[code]) button.dataset.label = labelPlacement[code];
    button.style.setProperty("--row", row);
    button.style.left = left + "%";
    button.style.width = right - left + "%";
    button.style.setProperty(
      "--dot-x",
      ((x - left) / (right - left)) * 100 + "%",
    );

    const dot = document.createElement("span");
    dot.className = "map-node";
    const label = document.createElement("span");
    label.className = "map-station-name";
    label.textContent = stationNames[code];
    button.append(dot, label);

    // Pointer gestures are handled on the diagram; keyboard activation stays on
    // each button.
    button.addEventListener("click", (event) => {
      if (event.detail || event.pointerType) return;
      dialog.close();
      onStation(code);
    });
    button.addEventListener("keydown", (event) => {
      if (
        event.key !== "Enter" ||
        !event.shiftKey ||
        !adjacentStations(selection[0]).includes(code)
      )
        return;
      event.preventDefault();
      if (!event.repeat) onNeighbor(code);
    });
    diagram.append(button);
    buttons.set(code, { button, dot, label });
  }

  function draw() {
    if (!dialog.open) return;
    const area = diagram.getBoundingClientRect();
    const scale = window.devicePixelRatio;
    canvas.width = Math.round(area.width * scale);
    canvas.height = Math.round(area.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.scale(scale, scale);
    context.lineWidth = 4;
    context.lineCap = "round";
    const points = new Map(
      [...buttons].map(([code, { dot }]) => {
        const rect = dot.getBoundingClientRect();
        return [
          code,
          [
            rect.left + rect.width / 2 - area.left,
            rect.top + rect.height / 2 - area.top,
          ],
        ];
      }),
    );

    for (const [key, colors] of segments) {
      const edge = mapEdgePoints(key, points);
      colors.forEach((color, index) => {
        const offset = (index - (colors.length - 1) / 2) * 5;
        const [from, to] = edgeLaneEnds[key] ?? [offset, offset];
        const lane = lanePoints(edge, from, to);
        context.beginPath();
        context.strokeStyle = color;
        context.moveTo(...lane[0]);
        for (const point of lane.slice(1)) context.lineTo(...point);
        context.stroke();
      });
    }
  }

  new ResizeObserver(draw).observe(diagram);
  return {
    open() {
      if (dialog.open) return;
      clearDrag();
      returnFocus = document.activeElement;
      dialog.inert = false;
      // Keep iOS status bar sampling outside the browser's modal top layer.
      dialog.show();
      main.inert = true;
      draw();
    },
    update(codes) {
      selection = codes;
      renderSelection();
      const neighbors = adjacentStations(codes[0]);
      for (const [id, { button }] of buttons) {
        if (neighbors.includes(id))
          button.setAttribute("aria-keyshortcuts", "Shift+Enter");
        else button.removeAttribute("aria-keyshortcuts");
        button.setAttribute("aria-pressed", String(codes.includes(id)));
        button.setAttribute("aria-label", stationNames[id]);
      }
      if (dialog.open)
        status.textContent =
          codes.map((code) => stationNames[code]).join(", ") + " selected.";
    },
  };
}
