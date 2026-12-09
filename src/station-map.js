import { constants } from "./constants.js";
import { layout } from "./data/map.js";
import { adjacentStations, routes, stationNames } from "./stations.js";

const routeColors = ["#c44339", "#4d8d27", "#d4860d", "#2c74b8"];

function routeSegments() {
  const segments = new Map();
  // Left-to-right lane order facing Manhattan, including where branches join.

  // Preserve: At Exchange Place, the red and green were crossing over
  // unnecessarily. Swapping the order at WTC–Exchange keeps the green line on
  // the inside during the turn northwards.
  for (const i of [1, 3, 2, 0]) {
    const route = routes[i];
    for (let index = 1; index < route.length; index++) {
      const key = [route[index - 1], route[index]].join("/");
      if (!segments.has(key)) segments.set(key, []);
      segments.get(key).push(routeColors[i]);
    }
  }
  return segments;
}

function bindStation(button, { onTap, onHold, onDrag }) {
  let press;
  let suppressClick = false;
  let holdTimer;

  function moved(event) {
    return (
      Math.hypot(event.clientX - press.x, event.clientY - press.y) >
      constants.dragThresholdPx
    );
  }

  function finish(event) {
    if (press?.id !== event.pointerId) return;
    const released = event.type === "pointerup";
    const dragged = press.moved || (released && moved(event));
    const held =
      released &&
      !dragged &&
      event.timeStamp - press.startedAt >= constants.stationHoldMs;
    suppressClick = dragged || held || !released;
    clearTimeout(holdTimer);
    press = undefined;
    onDrag(event, released && dragged ? "drop" : "end");
    if (held) onHold();
  }

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    suppressClick = false;
    press = {
      id: event.pointerId,
      moved: false,
      startedAt: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
    };
    button.setPointerCapture(event.pointerId);
    onDrag(event, "start");
    holdTimer = setTimeout(
      () => onDrag(event, "hold"),
      constants.stationHoldMs,
    );
  });
  button.addEventListener("pointermove", (event) => {
    if (press?.id !== event.pointerId) return;
    press.moved ||= moved(event);
    if (press.moved) {
      clearTimeout(holdTimer);
      onDrag(event, "move");
    }
  });

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, finish);
  }
  button.addEventListener("contextmenu", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    if (suppressClick && (event.detail || event.pointerType)) {
      suppressClick = false;
      return;
    }
    onTap();
  });
}

export function setupStationMap({ onStation, onNeighbor, onDrop }) {
  const dialog = document.querySelector("#station-map");
  const diagram = document.querySelector("#map-diagram");
  const canvas = diagram.querySelector("canvas");
  const status = document.querySelector("#map-status");
  const hint = document.querySelector("#map-drag-hint");
  const buttons = new Map();
  const segments = routeSegments();
  const heading = dialog.querySelector("h2");
  const idleTitle = heading.textContent;
  const [titlePrefix, titleJoin, titleDestination] = heading.children;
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
  let primary;
  let secondary;
  let preview;
  let pressedBackdrop = false;

  function outside(event) {
    if (event.target !== dialog) return false;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    return (
      event.clientX < left ||
      event.clientX >= right ||
      event.clientY < top ||
      event.clientY >= bottom
    );
  }

  // Preserve: Allow me to tap outside the map selector to close.
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = outside(event);
  });
  dialog.addEventListener("click", (event) => {
    if (pressedBackdrop && outside(event)) dialog.close();
    pressedBackdrop = false;
  });

  function renderSelection() {
    // Preserve: As soon as I start making a selection, the previous selection
    // shouldn't be indicated anymore.
    const first = preview ? preview.first : primary;
    const second = preview ? preview.second : secondary;
    const choices = preview?.choices ?? [];
    for (const [code, { button }] of buttons) {
      const selected = code === first || code === second;
      button.toggleAttribute("data-selected", selected);
      button.toggleAttribute("data-contact", code === preview?.contact);
      button.toggleAttribute("data-available", choices.includes(code));
    }
    // Preserve: Release to cancel cancels primary selection, so it should
    // replace the whole text.
    const prefix = !preview
      ? idleTitle
      : preview.cancel
        ? "Release to cancel"
        : "Show " + stationNames[first];
    const paired = preview && second;
    setTitlePart(titlePrefix, prefix);
    setTitlePart(titleJoin, paired ? " + " : "");
    setTitlePart(titleDestination, paired ? stationNames[second] : "");
    hint.toggleAttribute("data-visible", choices.length > 0);
  }

  function clearDrag() {
    preview = undefined;
    renderSelection();
  }

  function handleDrag(origin, event, phase) {
    if (!dialog.open) return;
    const neighbors = adjacentStations(origin);
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest(".map-station");
    const code = target?.dataset.station;
    const eligible = neighbors.includes(code);

    if (phase === "end" || phase === "drop") {
      clearDrag();
      if (phase === "drop" && eligible) {
        // Preserve: Drag and let go needs to close the selector!
        onDrop(origin, code);
        dialog.close();
      }
      return;
    }
    let first = origin;
    let second = eligible ? code : undefined;
    let contact = second ?? origin;
    let choices = neighbors;
    const cancel = phase === "move" && !eligible;
    if (phase === "hold" && adjacentStations(primary).includes(origin)) {
      first = primary;
      second = secondary === origin ? undefined : origin;
      choices = [];
    }
    if (cancel) contact = undefined;
    preview = { cancel, choices, contact, first, second };
    renderSelection();
  }

  dialog.addEventListener("close", clearDrag);

  // Divide each row at the midpoints between dots so adjoining targets never
  // overlap.
  const columns = { coast: 50, east: 68, middle: 50, west: 29 };
  for (const [code, row, side] of layout) {
    const x = columns[side];
    const rowColumns = layout
      .filter(([, r]) => r === row)
      .map(([, , col]) => columns[col]);
    const leftLimit = side === "east" ? x - 12 : 0;
    const rightLimit = side === "west" || side === "coast" ? x + 12 : 100;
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
    button.dataset.side = side;
    button.dataset.station = code;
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

    bindStation(button, {
      onDrag: (event, phase) => handleDrag(code, event, phase),
      onHold() {
        if (adjacentStations(primary).includes(code)) onNeighbor(code);
        else {
          onStation(code);
          dialog.close();
        }
      },
      onTap() {
        onStation(code);
        dialog.close();
      },
    });
    button.addEventListener("keydown", (event) => {
      if (
        event.key !== "Enter" ||
        !event.shiftKey ||
        !adjacentStations(primary).includes(code)
      )
        return;
      event.preventDefault();
      if (!event.repeat) onNeighbor(code);
    });
    diagram.append(button);
    buttons.set(code, { button, dot });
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
      const [[ax, ay], [bx, by]] = key
        .split("/")
        .map((code) => points.get(code));
      const distance = Math.hypot(bx - ax, by - ay);
      colors.forEach((color, index) => {
        const offset = (index - (colors.length - 1) / 2) * 5;
        const dx = ((ay - by) * offset) / distance;
        const dy = ((bx - ax) * offset) / distance;
        context.beginPath();
        context.strokeStyle = color;
        context.moveTo(ax + dx, ay + dy);
        context.lineTo(bx + dx, by + dy);
        context.stroke();
      });
    }
  }

  new ResizeObserver(draw).observe(diagram);
  return {
    open() {
      dialog.showModal();
      draw();
    },
    update(code, nearby) {
      primary = code;
      secondary = nearby;
      renderSelection();
      const neighbors = adjacentStations(code);
      for (const [id, { button }] of buttons) {
        if (neighbors.includes(id))
          button.setAttribute("aria-keyshortcuts", "Shift+Enter");
        else button.removeAttribute("aria-keyshortcuts");
        button.setAttribute(
          "aria-pressed",
          String(id === code || id === nearby),
        );
        button.setAttribute(
          "aria-label",
          stationNames[id] +
            (id === code ? ", primary" : id === nearby ? ", adjacent" : ""),
        );
      }
      if (dialog.open)
        status.textContent = nearby
          ? stationNames[nearby] + " shown below."
          : "No adjacent station selected.";
    },
  };
}
