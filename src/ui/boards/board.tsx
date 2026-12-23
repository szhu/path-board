import type { AlertLevel } from "../../transit/alerts.ts";
import type { BoardState, TrainRow } from "./board-state.ts";
import { directionNames, stationNames } from "../../transit/stations.ts";
import { ScheduledIcon } from "../icons.tsx";
import { AlertIcon, RouteMarkers } from "../route-markers.tsx";

export interface BoardActions {
  changeDestination: (code: string | null, fromKeyboard: boolean) => void;
  changeDirection: (
    heading: string,
    anchor: string,
    fromKeyboard: boolean,
  ) => void;
  revealAlerts: () => void;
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
  const { train } = props.row;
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

export function DepartureBoard(props: {
  actions: BoardActions;
  alertLevel: AlertLevel | undefined;
  board: BoardState;
  destinationFilter: string | undefined;
  directionFilter: string;
  showDirections: boolean;
}) {
  const { code, groups, notice, trains: rows } = props.board;
  const level = props.alertLevel;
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
          data-hide-directions={props.showDirections ? undefined : ""}
        >
          {groups.map((group) => {
            const heading = group.heading;
            return (
              <li className="direction-group" key={heading ?? "unknown"}>
                <div
                  className="direction-heading-slot"
                  inert={!props.showDirections}
                >
                  <div className="direction-heading-clip">
                    {heading ? (
                      <button
                        type="button"
                        className="direction-heading"
                        data-direction={heading}
                        aria-pressed={props.directionFilter === heading}
                        onClick={(event) =>
                          props.actions.changeDirection(
                            heading,
                            code,
                            !event.detail,
                          )
                        }
                      >
                        <svg
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 12h15m-6-6 6 6-6 6" />
                        </svg>
                        {directionNames[heading]}
                      </button>
                    ) : (
                      <div className="direction-heading">Other departures</div>
                    )}
                  </div>
                </div>
                <ul className="direction-trains">
                  {group.rows.map((row) => (
                    <Train
                      key={row.rowKey}
                      row={row}
                      actions={props.actions}
                      pressed={props.destinationFilter === row.train.target}
                    />
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
        <p className="empty" hidden={!notice}>
          {notice}
        </p>
      </section>
    </div>
  );
}
