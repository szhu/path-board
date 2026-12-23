import { z } from "zod";
import type { AlertEvent, AlertLevel, AlertUpdate } from "../transit/alerts.ts";
import { required } from "../extends/typescript.ts";
import { fetchViaProxy } from "../proxy/client.ts";
import { alertScope } from "../transit/alerts.ts";
import { feeds } from "./feeds.ts";

const optionalString = z.string().optional().catch(undefined);
const optionalId = z
  .union([z.string(), z.number()])
  .optional()
  .catch(undefined);
const alertFeed = z.array(
  z
    .object({
      ebid: optionalId,
      messageid: optionalId,
      sentdate2: optionalString,
      SentMessage: optionalString,
      state: z.unknown().optional(),
      Subject: optionalString,
      TemplateName: optionalString,
    })
    .catch({}),
);

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
function identifier(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : text(value);
}

// PATH provides the event ID and lifecycle state directly; no text-based
// inference is used to decide whether an event has been resolved.
export function groupAlerts(rows: unknown): AlertEvent[] {
  const parsed = alertFeed.safeParse(rows);
  if (!parsed.success)
    throw new Error("Invalid alerts feed", { cause: parsed.error });
  const groups = new Map<string, AlertUpdate[]>();
  for (const [index, row] of parsed.data.entries()) {
    const message = text(row.SentMessage);
    const subject = text(row.Subject);
    const template = text(row.TemplateName);
    const state = row.state ?? null;
    const eventId = identifier(row.ebid);
    const updateId = identifier(row.messageid);
    const [, dateText] = text(row.sentdate2).match(/^\/Date\((\d+)\)\/$/) ?? [];
    const date = Number(dateText);
    const timestamp = Number.isFinite(new Date(date).getTime()) ? date : 0;
    if (
      !message &&
      !subject &&
      !template &&
      !text(state) &&
      !eventId &&
      !updateId &&
      !timestamp
    )
      continue;
    const id = eventId
      ? "event:" + eventId
      : updateId
        ? "update:" + updateId
        : "row:" + index;
    const update = {
      message: message || "?",
      state,
      subject,
      template,
      timestamp,
    };
    if (!groups.has(id)) groups.set(id, []);
    required(groups.get(id)).push(update);
  }

  if (parsed.data.length && !groups.size) throw Error("No usable alerts");

  return [...groups]
    .map(([id, updates]) => {
      updates.sort((a, b) => b.timestamp - a.timestamp);
      const latest = required(updates[0]);
      const state = latest.state;
      const level: AlertLevel = state === "Open" ? "warn" : "info";
      // The newest update with a detectable scope supplies the event's badges.
      const scope = updates
        .map(alertScope)
        .find(
          (scope) => scope.lineCodes.length || scope.stationCodes.length,
        ) ?? { lineCodes: [], relatedLines: [], stationCodes: [] };
      return { id, level, state, updates, ...scope };
    })
    .sort(
      (a, b) =>
        required(b.updates[0]).timestamp - required(a.updates[0]).timestamp,
    );
}

export async function queryAlerts(requestSignal: AbortSignal) {
  const response = await fetchViaProxy(feeds.alerts, {
    headers: { Accept: "application/json" },
    signal: requestSignal,
  });
  if (!response.ok) throw Error("Alerts unavailable");
  // Preserve: As for filtering, I just want to display what they display on the
  // website.
  const rows = await response.json();
  requestSignal.throwIfAborted();
  return groupAlerts(rows);
}
