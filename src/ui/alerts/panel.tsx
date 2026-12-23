import type { RefObject } from "react";
import { useRef, useState } from "react";
import type { AlertEvent, AlertUpdate } from "../../transit/alerts.ts";
import { lines } from "../../transit/stations.ts";
import { timeFormat } from "../format.ts";
import { AlertIcon, RouteMarkers } from "../route-markers.tsx";
import { alertMessageParts, alertMessageText, alertTitle } from "./format.ts";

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

export function AlertsPanel(props: {
  alerts: AlertEvent[] | undefined;
  failed: boolean;
  onToggle: () => void;
  open: boolean;
  panelRef: RefObject<HTMLElement | null>;
  toggleRef: RefObject<HTMLButtonElement | null>;
}) {
  const { panelRef, toggleRef } = props;
  const alertEvents = props.alerts ?? [];
  const alertLevel = alertEvents.length
    ? alertEvents.some((event) => event.level === "warn")
      ? "warn"
      : "info"
    : undefined;
  const alertInfo = props.failed
    ? props.alerts
      ? "Update unavailable. Showing the last received notices."
      : "Service alerts are unavailable."
    : props.alerts
      ? alertEvents.length
        ? ""
        : "No notices from PATH."
      : "Loading alerts…";
  return (
    <>
      <footer className="ticker">
        <button
          ref={toggleRef}
          id="alerts-toggle"
          onClick={props.onToggle}
          type="button"
          aria-expanded={props.open}
          aria-controls="alerts-panel"
        >
          <span id="alerts-caution" hidden={!alertLevel}>
            {alertLevel && <AlertIcon level={alertLevel} />}
          </span>
          <span id="alerts-label">
            {props.failed || !props.alerts
              ? "Service alerts"
              : alertTitle(alertEvents)}
          </span>
        </button>
      </footer>
      <section
        ref={panelRef}
        id="alerts-panel"
        aria-label="Service alerts"
        inert={!props.open}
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
    </>
  );
}

export function useAlertsPanel() {
  const panelRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  async function reveal() {
    const panel = panelRef.current;
    if (!panel) return;
    await new Promise<number>(requestAnimationFrame);
    await Promise.allSettled(
      panel.getAnimations().map((animation) => animation.finished),
    );
    if (panel.inert || !panel.isConnected) return;
    toggleRef.current?.focus({ preventScroll: true });
    const bounds = panel.getBoundingClientRect();
    panel.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: bounds.height > window.innerHeight ? "start" : "nearest",
    });
  }

  return { panelRef, reveal, toggleRef };
}
