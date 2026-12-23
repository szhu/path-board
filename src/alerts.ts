import { z } from "zod";
import { required } from "./invariants.ts";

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

export type AlertLevel = "warn" | "info";

export interface AlertUpdate {
  message: string;
  state: unknown;
  subject: string;
  template: string;
  timestamp: number;
}

export interface AlertEvent {
  id: string;
  level: AlertLevel;
  lineCodes: string[];
  relatedLines: string[];
  state: unknown;
  stationCodes: string[];
  updates: AlertUpdate[];
}

import { alertStationAliases } from "./data/path.ts";
import { lines, stationEntries } from "./stations.ts";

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

export function alertMessageText(
  message: string,
  formattedTime: string | undefined,
) {
  if (!formattedTime) return message;
  const [prefix, prefixTime] =
    /^(\d{1,2}:\d{2}\s+[AP]M):\s*/i.exec(message) ?? [];
  if (!prefix || !prefixTime) return message;
  const normalizeTime = (time: string) =>
    time.replace(/^0/, "").replace(/\s+/g, " ").toUpperCase();
  return normalizeTime(prefixTime) === normalizeTime(formattedTime)
    ? message.slice(prefix.length)
    : message;
}

export function alertMessageParts(
  message: string,
): { href?: string; text: string }[] {
  const parts = [];
  let offset = 0;
  for (const match of message.matchAll(/\bhttps?:\/\/[^\s<>"']+/gi)) {
    let text = match[0].replace(/[.,!?;:]+$/, "");
    // Keep balanced URL parentheses, but leave enclosing sentence punctuation
    // outside.
    while (
      text.endsWith(")") &&
      text.split(")").length > text.split("(").length
    )
      text = text.slice(0, -1);
    try {
      const url = new URL(text);
      if (url.username || url.password) continue;
      if (match.index > offset)
        parts.push({ text: message.slice(offset, match.index) });
      parts.push({ href: url.href, text });
      offset = match.index + text.length;
    } catch {
      // Leave malformed URLs as ordinary message text.
    }
  }
  if (offset < message.length) parts.push({ text: message.slice(offset) });
  return parts;
}

export function alertTitle(events: AlertEvent[]) {
  const count = events.length;
  return (count || "No") + " service alert" + (count === 1 ? "" : "s");
}

const viaTokens = lines
  .filter((line) => line.via)
  .flatMap((line) => [
    line.via,
    ...Object.keys(alertStationAliases).filter(
      (alias) => alertStationAliases[alias] === line.via,
    ),
  ]);
const viaPattern = viaTokens.length
  ? "(?:\\s+VIA\\s+(?:" + viaTokens.join("|") + "))?"
  : "";
const linePattern = new RegExp(
  "\\b[A-Z0-9]+\\s*[-–—]\\s*[A-Z0-9]+" + viaPattern + "\\b",
  "g",
);

function mentionedLines(message: string) {
  const codes = (message.toUpperCase().match(linePattern) ?? []).map((code) =>
    code
      .replace(/[–—]/g, "-")
      .replace(/\b[A-Z0-9]+\b/g, (token) => alertStationAliases[token] ?? token)
      .replace(/\s*-\s*/g, "-")
      .replace(/\s+VIA\s+/g, " VIA "),
  );
  return lines.filter(
    (line) =>
      codes.includes(line.code) ||
      codes.includes(
        line.ends.slice().reverse().join("-") +
          (line.via ? " VIA " + line.via : ""),
      ),
  );
}

const stationPatterns = stationEntries.map(
  ([code, name]): [string, RegExp, RegExp] => {
    const label = name
      .replace(/^(\d+)(?:st|nd|rd|th)\b/i, "$1(?:st|nd|rd|th)?")
      .replace(/\bStreet$/i, "St(?:reet)?\\.?");
    // Names and abbreviations are derived from the shared station definitions.
    return [
      code,
      new RegExp("\\b(?:" + label + ")\\b(?![\\s-]*bound\\b)", "gi"),
      new RegExp("\\b" + code + "\\b(?![\\s-]*[Bb]ound\\b)", "g"),
    ];
  },
);

function mentionedStations(text: string) {
  return stationPatterns
    .filter(([, name, code]) =>
      [name, code].some((pattern) => {
        pattern.lastIndex = 0;
        return pattern.test(text);
      }),
    )
    .map(([code]) => code);
}

function alertScope(update: AlertUpdate) {
  const mentioned = mentionedLines(update.message + " " + update.subject);
  if (mentioned.length)
    return {
      lineCodes: mentioned.map((line) => line.code),
      relatedLines: mentioned.map((line) => line.code),
      stationCodes: [],
    };
  // Prefer the publisher's subject and template over a body that might also
  // mention alternate stations or track destinations.
  const stationCodes =
    [update.subject, update.template, update.message]
      .map(mentionedStations)
      .find((codes) => codes.length) ?? [];
  const relatedLines = lines
    .filter(
      (line) =>
        !line.components &&
        stationCodes.some((code) => line.stops.includes(code)),
    )
    .map((line) => line.code);
  return { lineCodes: [], relatedLines, stationCodes };
}

export function alertTargets(events: AlertEvent[]) {
  const lines = new Map<string, AlertLevel>(),
    stations = new Map<string, AlertLevel>();
  function add(
    targets: Map<string, AlertLevel>,
    codes: string[],
    level: AlertLevel,
  ) {
    for (const code of codes) {
      if (targets.get(code) !== "warn") targets.set(code, level);
    }
  }
  for (const event of events) {
    add(lines, event.lineCodes, event.level);
    add(stations, event.stationCodes, event.level);
  }
  return { lines, stations };
}

export function lineAlertLevel(
  code: string | undefined,
  alerts: Map<string, AlertLevel>,
): AlertLevel | undefined {
  const line = lines.find((line) => line.code === code);
  const levels = [
    code === undefined ? undefined : alerts.get(code),
    ...lines
      .filter((component) => line?.components?.includes(component.scheduleId))
      .map((component) => alerts.get(component.code)),
  ];
  if (levels.includes("warn")) return "warn";
  if (levels.includes("info")) return "info";
}
