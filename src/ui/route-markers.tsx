import type { CSSProperties } from "react";
import type { AlertLevel } from "../transit/alerts.ts";
import { routeFill } from "./format.ts";
import { CautionIcon, DirectionIcon, InfoIcon } from "./icons.tsx";

export function AlertIcon(props: { level: AlertLevel }) {
  return props.level === "warn" ? <CautionIcon /> : <InfoIcon />;
}

export function RouteMarkers(props: {
  alert?: { level: AlertLevel; line: string | undefined };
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
