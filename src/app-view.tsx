import type { CSSProperties, RefObject } from "react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { AlertEvent, AlertLevel, AlertUpdate } from "./alerts.ts";
import type { AppModel, BoardProjection } from "./app-model.ts";
import type { TrainRow } from "./board-model.ts";
import { alertMessageParts, alertMessageText, alertTitle } from "./alerts.ts";
import { routeFill, timeFormat } from "./board-format.ts";
import {
  CautionIcon,
  DirectionIcon,
  InfoIcon,
  ScheduledIcon,
} from "./icons.tsx";
import { StationMapView } from "./map-view.tsx";
import { RangeLabel } from "./range-label.tsx";
import { RefreshButton } from "./refresh-button.tsx";
import { lines, stationNames } from "./stations.ts";

interface BoardActions {
  changeDestination: (
    code: string | null,
    direction: string | undefined,
    anchor: string,
    fromKeyboard: boolean,
  ) => void;
  revealAlerts: () => void;
}
interface Actions extends BoardActions {
  clearFilter: (fromKeyboard: boolean) => void;
  refresh: () => void;
  reload: () => void;
  select: (codes: string[], animate: boolean) => void;
  skipBoardTransition: () => void;
  switchFilter: () => void;
  toggleAlerts: () => void;
  toggleTheme: () => void;
}

function AlertIcon(props: { level: AlertLevel }) {
  return props.level === "warn" ? <CautionIcon /> : <InfoIcon />;
}

function RouteMarkers(props: {
  alert?: TrainRow["alert"];
  color: string | null;
  direction?: string;
  onAlert?: () => void;
}) {
  return (
    <span className="route-markers">
      <span
        className="route"
        aria-hidden="true"
        data-direction={props.direction}
        data-unknown={props.color ? undefined : ""}
        style={
          props.color
            ? ({ "--route": routeFill(props.color) } as CSSProperties)
            : undefined
        }
      >
        {props.direction && <DirectionIcon />}
      </span>
      {props.alert &&
        (props.onAlert ? (
          <button
            className="route-alert-badge"
            type="button"
            aria-label={"Show service alerts for " + props.alert.line}
            aria-controls="alerts-panel"
            onClick={props.onAlert}
          >
            <AlertIcon level={props.alert.level} />
          </button>
        ) : (
          <span className="route-alert-badge" aria-hidden="true">
            <AlertIcon level={props.alert.level} />
          </span>
        ))}
    </span>
  );
}

function Arrival(props: { row: TrainRow }) {
  const { minutes, departed, train, unconfirmed } = props.row;
  const display =
    minutes === null
      ? "?"
      : departed
        ? "Departed"
        : minutes
          ? String(minutes) + "min"
          : "Due";
  const note = train.scheduled
    ? unconfirmed
      ? "Scheduled departure, no corroborating live predictions"
      : "Scheduled departure, not a live prediction"
    : unconfirmed
      ? "outdated live prediction"
      : undefined;
  const title = train.scheduled
    ? note
    : minutes === null
      ? "ETA unavailable"
      : departed
        ? "Based on PATH’s last prediction"
        : undefined;
  // Preserve: Show an icon next to the scheduled ones.
  return (
    <span
      className="eta"
      title={title}
      aria-label={note ? display + ", " + note : undefined}
    >
      {train.scheduled && <ScheduledIcon />}
      {minutes !== null && !departed && minutes ? (
        <>
          <span className="eta-value">{minutes}</span>
          <span className="minutes">min</span>
        </>
      ) : (
        display
      )}
    </span>
  );
}

function Train(props: {
  actions: BoardActions;
  pressed: boolean;
  row: TrainRow;
}) {
  const { train, direction, station } = props.row;
  const filterable =
    train.target !== null && Object.hasOwn(stationNames, train.target);
  return (
    <li
      className="train"
      data-row-key={props.row.rowKey}
      data-unconfirmed={props.row.unconfirmed ? "" : undefined}
    >
      <RouteMarkers
        color={train.color}
        direction={direction}
        alert={props.row.alert}
        onAlert={props.actions.revealAlerts}
      />
      {filterable ? (
        <button
          type="button"
          className="destination"
          data-target={train.target}
          aria-pressed={props.pressed}
          title={train.name ? undefined : "Destination unavailable"}
          onClick={(event) =>
            props.actions.changeDestination(
              props.pressed ? "" : train.target,
              direction,
              station,
              !event.detail,
            )
          }
        >
          {train.name || "?"}
        </button>
      ) : (
        <span
          className="destination"
          title={train.name ? undefined : "Destination unavailable"}
        >
          {train.name || "?"}
        </span>
      )}
      <Arrival row={props.row} />
    </li>
  );
}

function NoticeBoard(props: {
  actions: BoardActions;
  board: BoardProjection;
  model: AppModel;
}) {
  const { code, notice, trains: rows } = props.board;
  const level = props.model.targets.stations.get(code);
  const name = stationNames[code];
  return (
    <div
      className="station-board"
      data-station-board={code}
      style={{ viewTransitionName: "station-" + code }}
    >
      <section className="unit" aria-labelledby={"board-" + code + "-title"}>
        <header className="station-head">
          <h2 id={"board-" + code + "-title"}>{name}</h2>
          <button
            className="station-alert"
            type="button"
            aria-controls="alerts-panel"
            aria-label={"Show service alerts for " + name}
            data-level={level ?? ""}
            hidden={!level}
            onClick={props.actions.revealAlerts}
          >
            {level && <AlertIcon level={level} />}
          </button>
        </header>
        <ul
          className="departures"
          aria-label={name + " departures"}
          hidden={!rows.length}
        >
          {rows.map((row) => (
            <Train
              key={row.rowKey}
              row={row}
              actions={props.actions}
              pressed={
                Boolean(props.model.input.filter.terminal) &&
                props.model.filter.matches(row.train)
              }
            />
          ))}
        </ul>
        <p className="empty" hidden={!notice}>
          {notice}
        </p>
      </section>
    </div>
  );
}

function AlertMessage(props: { update: AlertUpdate }) {
  const time = props.update.timestamp
    ? timeFormat.format(props.update.timestamp)
    : undefined;
  const parts = alertMessageParts(alertMessageText(props.update.message, time));
  return (
    <div className="alert-update">
      {time ? (
        <time className="alert-time">{time + " ET"}</time>
      ) : (
        <span className="alert-time">?</span>
      )}
      {parts.map((part, i) =>
        part.href ? (
          <a key={i} href={part.href} target="_blank" rel="noopener noreferrer">
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </div>
  );
}

function EventNotice(props: { event: AlertEvent }) {
  const [open, setOpen] = useState(false);
  const related = props.event.relatedLines.flatMap((code) => {
    const line = lines.find((item) => item.code === code);
    return line ? [line] : [];
  });
  const first = props.event.updates[0];
  const earlierCount = props.event.updates.length - 1;
  return (
    <li data-level={props.event.level}>
      <span
        className="alert-markers"
        role="img"
        aria-label={
          (props.event.level === "warn" ? "Warning" : "Informational alert") +
          (props.event.relatedLines.length
            ? ", " + props.event.relatedLines.join(", ")
            : "")
        }
      >
        {related.length ? (
          related.map((line) => (
            <RouteMarkers
              key={line.code}
              color={line.color}
              alert={{ level: props.event.level, line: line.code }}
            />
          ))
        ) : (
          <AlertIcon level={props.event.level} />
        )}
      </span>
      <div className="alert-body">
        {first && <AlertMessage update={first} />}
        {earlierCount > 0 && (
          <>
            <button
              type="button"
              className="alert-history-toggle"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {earlierCount +
                " earlier update" +
                (earlierCount === 1 ? "" : "s")}
            </button>
            <div className="alert-history" inert={!open}>
              <div className="alert-history-clip">
                {props.event.updates.slice(1).map((update, i) => (
                  <AlertMessage key={i} update={update} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </li>
  );
}

export function AppView(props: {
  actions: Actions;
  filterSlotRef: RefObject<HTMLDivElement | null>;
  mainRef: RefObject<HTMLElement | null>;
  model: AppModel;
  statusBarRef: RefObject<HTMLDivElement | null>;
  themeOverridden: boolean;
}) {
  // Extract the DOM refs so React Compiler can track each independently of the
  // remaining props.
  const { mainRef, statusBarRef, filterSlotRef } = props;
  const { input, filter } = props.model;
  const alertEvents = input.alerts ?? [];
  const alertLevel = alertEvents.length
    ? alertEvents.some((event) => event.level === "warn")
      ? "warn"
      : "info"
    : undefined;
  const alertInfo = input.alertsFailed
    ? input.alerts
      ? "Update unavailable. Showing the last received notices."
      : "Service alerts are unavailable."
    : input.alerts
      ? alertEvents.length
        ? ""
        : "No notices from PATH."
      : "Loading alerts…";
  const [map, setMap] = useState({ open: false, session: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const alertsPanel = useRef<HTMLElement>(null);
  const alertsToggle = useRef<HTMLButtonElement>(null);

  // Preserve: Open and close the modal without waiting for animations or the
  // status bar.
  function openMap() {
    props.actions.skipBoardTransition();
    setMap((previous) => ({ open: true, session: previous.session + 1 }));
  }

  function closeMap() {
    flushSync(() => setMap((previous) => ({ ...previous, open: false })));
    trigger.current?.focus({ preventScroll: true });
  }

  // Preserve: For lines mentioned in service alerts, show a small uncolored
  // caution badge next to the circle. When you click it, open service alerts,
  // smooth scrolling to show all of them.
  async function revealAlerts() {
    props.actions.revealAlerts();
    const panel = alertsPanel.current;
    if (!panel) return;
    await new Promise<number>(requestAnimationFrame);
    await Promise.allSettled(
      panel.getAnimations().map((animation) => animation.finished),
    );
    if (panel.inert || !panel.isConnected) return;
    alertsToggle.current?.focus({ preventScroll: true });
    const bounds = panel.getBoundingClientRect();
    panel.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: bounds.height > window.innerHeight ? "start" : "nearest",
    });
  }

  return (
    <>
      <div ref={statusBarRef} className="status-bar-color" aria-hidden="true" />
      <main ref={mainRef} className="shell" inert={map.open}>
        <header className="masthead">
          <h1>
            <button
              className="wordmark"
              type="button"
              aria-description="Switch between light and dark; pressed when using a fixed theme"
              aria-pressed={props.themeOverridden}
              onClick={props.actions.toggleTheme}
            >
              <span className="wordmark-path">PATH</span> Board
            </button>
          </h1>
          <RefreshButton
            input={input}
            onRefresh={props.actions.refresh}
            onReload={props.actions.reload}
          />
        </header>
        <div className="picker">
          <span id="station-label" className="picker-label">
            Station
          </span>
          <button
            type="button"
            id="primary"
            ref={trigger}
            onClick={openMap}
            className="map-trigger"
            aria-haspopup="dialog"
            aria-controls="station-map"
            aria-labelledby="station-label primary-name"
          >
            <span
              id="primary-name"
              className="station-range"
              title={
                input.selection.length
                  ? [
                      input.selection[0],
                      ...(input.selection.length > 1
                        ? [input.selection.at(-1)]
                        : []),
                    ]
                      .map((code) => stationNames[code ?? ""])
                      .join(" – ")
                  : "Choose a station"
              }
            >
              <RangeLabel codes={input.selection} />
            </span>
          </button>
        </div>
        <div ref={filterSlotRef} className="filter-slot">
          <div id="destination-filter" hidden={!input.filter.terminal}>
            <div className="destination-filter-choice">
              <span id="destination-filter-label" role="status">
                {filter.label}
              </span>
              <button
                id="switch-destination-mode"
                onClick={props.actions.switchFilter}
                type="button"
                aria-label={
                  filter.byDirection
                    ? "Filter by terminal"
                    : "Filter by direction"
                }
                hidden={!filter.switchable}
              >
                <svg
                  viewBox="0 0 20 16"
                  width="18"
                  height="15"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M2 5h15l-3-3M18 11H3l3 3" />
                </svg>
              </button>
            </div>
            <button
              id="clear-destination"
              onClick={(event) => props.actions.clearFilter(!event.detail)}
              type="button"
              aria-label="Clear destination filter"
            >
              Clear ×
            </button>
          </div>
        </div>
        <div className="station-boards">
          {props.model.boards.map((board) => (
            <NoticeBoard
              key={board.code}
              board={board}
              actions={{
                changeDestination: props.actions.changeDestination,
                revealAlerts: () => void revealAlerts(),
              }}
              model={props.model}
            />
          ))}
        </div>
        <footer className="ticker">
          <button
            ref={alertsToggle}
            id="alerts-toggle"
            onClick={props.actions.toggleAlerts}
            type="button"
            aria-expanded={input.openAlerts}
            aria-controls="alerts-panel"
          >
            <span id="alerts-caution" hidden={!alertLevel}>
              {alertLevel && <AlertIcon level={alertLevel} />}
            </span>
            <span id="alerts-label">
              {input.alertsFailed || !input.alerts
                ? "Service alerts"
                : alertTitle(alertEvents)}
            </span>
          </button>
        </footer>
        <section
          ref={alertsPanel}
          id="alerts-panel"
          aria-label="Service alerts"
          inert={!input.openAlerts}
        >
          <div className="alerts-clip">
            <div className="alerts-content">
              <p id="alerts-info" hidden={!alertInfo}>
                {alertInfo}
              </p>
              <ul id="alerts-list">
                {alertEvents.map((event) => (
                  <EventNotice key={event.id} event={event} />
                ))}
              </ul>
            </div>
          </div>
        </section>
        <p className="app-note">
          This is an unofficial app. Times may be inaccurate.{" "}
          <span className="official-links">
            Official links:{" "}
            <a href="https://www.panynj.gov/path/en/index.html">
              live departures
            </a>{" "}
            ·{" "}
            <a href="https://www.panynj.gov/path/en/alerts.html">
              service alerts
            </a>
          </span>
          <span id="prediction-note" hidden={!props.model.predictionNote}>
            {props.model.predictionNote}
          </span>
        </p>
      </main>
      <StationMapView
        key={map.session}
        open={map.open}
        onClose={closeMap}
        onSelect={props.actions.select}
        selection={input.selection}
      />
    </>
  );
}
