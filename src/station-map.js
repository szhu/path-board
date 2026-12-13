import { constants } from "./constants.js";
import { columns, layout } from "./data/map.js";
import {
  adjacentStations,
  extendStationRange,
  routeEdges,
  routes,
  setRangeLabel,
  stationNames,
} from "./stations.js";

const routeColors = ["#c44339", "#4d8d27", "#d4860d", "#2c74b8"];

function routeSegments() {
  const segments = new Map();
  // Left-to-right lane order facing Manhattan, including where branches join.

  // Preserve: At Exchange Place, the red and green were crossing over
  // unnecessarily. Swapping the order at WTC–Exchange keeps the green line on
  // the inside during the turn northwards.
  for (const i of [1, 3, 2, 0]) {
    const route = routes[i];
    for (const edge of routeEdges(route)) {
      const key = edge.join("/");
      if (!segments.has(key)) segments.set(key, []);
      segments.get(key).push(routeColors[i]);
    }
  }
  return segments;
}

// Preserve: Have curved turns instead of angles where possible. Make the curves
// as large as possible without messing up alignment of things that should be in
// a row.

// Draw the major route bends, not a separate decorative S-curve at every
// station.
function cubicPoints(start, c, d, end) {
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32,
      k = 1 - t;
    return [0, 1].map(
      (j) =>
        k * k * k * start[j] +
        3 * k * k * t * c[j] +
        3 * k * t * t * d[j] +
        t * t * t * end[j],
    );
  });
}
function arcPoints(angle, point) {
  return Array.from({ length: 33 }, (_, i) => point((angle * i) / 32));
}
function joinPoints(...pieces) {
  const joined = [];
  for (const piece of pieces)
    for (const point of piece) {
      const last = joined.at(-1);
      if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-7)
        joined.push(point);
    }
  return joined;
}

export function mapEdgePoints(key, points) {
  const [a, b] = key.split("/");
  const start = points.get(a),
    end = points.get(b);
  const [ax, ay] = start,
    [bx, by] = end,
    dx = bx - ax,
    dy = by - ay;

  // Hoboken is a stub terminal: turn west, then green continues straight south
  // and blue doubles back into the uptown crossing.
  if (key === "HOB/NEW") {
    const r = Math.min(-dx, dy);
    const arc = arcPoints(Math.PI / 2, (t) => [
      ax - r * Math.sin(t),
      ay + r * (1 - Math.cos(t)),
    ]);
    return joinPoints(arc, [end]);
  }

  // Blue and orange use the same eastward corridor and Manhattan turn. Their
  // lanes are separated by the normal offsets below.
  if (key === "HOB/CHR" || key === "NEW/CHR") {
    const [hx, hy] = points.get("HOB"),
      [nx, ny] = points.get("NEW");
    const r = Math.min((bx - hx) * 0.32, (ny - by) * 0.25);
    const crossY = by + r;
    const last = arcPoints(Math.PI / 2, (t) => [
      bx - r + r * Math.sin(t),
      by + r * Math.cos(t),
    ]);
    if (key === "HOB/CHR") {
      const rx = Math.max(3, hx - nx - 8),
        ry = (crossY - hy) / 2;
      const u = arcPoints(Math.PI, (t) => [
        hx - rx * Math.sin(t),
        hy + ry * (1 - Math.cos(t)),
      ]);
      return joinPoints(u, last);
    }
    const nr = Math.min((ay - crossY) * 0.75, (hx - ax) * 0.9);
    const corner = arcPoints(Math.PI / 2, (t) => [
      ax + nr * (1 - Math.cos(t)),
      crossY + nr * (1 - Math.sin(t)),
    ]);
    return joinPoints([start], corner, last);
  }
  if (key === "JSQ/GRV")
    return cubicPoints(
      start,
      [ax, ay + dy * 0.68],
      [ax + dx * 0.28, by - dy * 0.04],
      end,
    );
  if (key === "GRV/NEW")
    return cubicPoints(start, [ax + dx * 0.8, ay], [bx, ay + dy * 0.45], end);
  if (key === "NEW/EXP") {
    const [wx, wy] = points.get("WTC");
    // Meet the straight red/green WTC approach tangentially.
    const run = dx * 0.65;
    return cubicPoints(
      start,
      [ax, ay + dy * 0.62],
      [bx - run, by - (run * (wy - by)) / (wx - bx)],
      end,
    );
  }
  return [start, end];
}

// Around the river crossings, neighboring routes retain distinct, parallel
// lanes even where their station-to-station edges differ.
const edgeLaneEnds = {
  "GRV/NEW": [-2.5, -2.5],
  "HOB/CHR": [-2.5, -2.5],
  "HOB/NEW": [2.5, 2.5],
  "NEW/CHR": [2.5, 2.5],
  "NEW/EXP": [-2.5, -2.5],
};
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
    button.dataset.side =
      side === "grove" ? "west" : side === "terminal" ? "coast" : side;
    button.dataset.station = code;
    const labelPlacement = {
      EXP: "below-left",
      HOB: "above",
      NEW: "below-right",
    }[code];
    if (labelPlacement) button.dataset.label = labelPlacement;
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
