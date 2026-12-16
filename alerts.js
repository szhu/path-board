import { alertStationAliases } from "./data/path.js";
import { lines, stationEntries } from "./stations.js";

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
function identifier(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : text(value);
}

// PATH provides the event ID and lifecycle state directly; no text-based
// inference is used to decide whether an event has been resolved.
export function groupAlerts(rows) {
  if (!Array.isArray(rows)) throw Error("Invalid alerts feed");
  const groups = new Map();
  for (const [index, row] of rows.entries()) {
    const message = text(row?.SentMessage);
    const subject = text(row?.Subject);
    const template = text(row?.TemplateName);
    const state = row?.state ?? null;
    const eventId = identifier(row?.ebid);
    const updateId = identifier(row?.messageid);
    const [, dateText] =
      text(row?.sentdate2).match(/^\/Date\((\d+)\)\/$/) ?? [];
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
    groups.get(id).push(update);
  }
  if (rows.length && !groups.size) throw Error("No usable alerts");
  return [...groups]
    .map(([id, updates]) => {
      updates.sort((a, b) => b.timestamp - a.timestamp);
      const latest = updates[0];
      const state = latest.state;
      const level = state === "Open" ? "warn" : "info";
      // The newest update with a detectable scope supplies the event's badges.
      const scope = updates
        .map(alertScope)
        .find(
          (scope) => scope.lineCodes.length || scope.stationCodes.length,
        ) ?? { lineCodes: [], relatedLines: [], stationCodes: [] };
      return { id, level, state, updates, ...scope };
    })
    .sort((a, b) => b.updates[0].timestamp - a.updates[0].timestamp);
}

export function alertMessageText(message, formattedTime) {
  if (!formattedTime) return message;
  const [prefix, prefixTime] =
    /^(\d{1,2}:\d{2}\s+[AP]M):\s*/i.exec(message) ?? [];
  if (!prefix) return message;
  const normalizeTime = (time) =>
    time.replace(/^0/, "").replace(/\s+/g, " ").toUpperCase();
  return normalizeTime(prefixTime) === normalizeTime(formattedTime)
    ? message.slice(prefix.length)
    : message;
}

export function alertMessageParts(message) {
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

export function alertTitle(events) {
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

function mentionedLines(message) {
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

const stationPatterns = stationEntries.map(([code, name]) => {
  const label = name
    .replace(/^(\d+)(?:st|nd|rd|th)\b/i, "$1(?:st|nd|rd|th)?")
    .replace(/\bStreet$/i, "St(?:reet)?\\.?");
  // Names and abbreviations are derived from the shared station definitions.
  return [
    code,
    new RegExp("\\b(?:" + label + ")\\b(?![\\s-]*bound\\b)", "gi"),
    new RegExp("\\b" + code + "\\b(?![\\s-]*[Bb]ound\\b)", "g"),
  ];
});
function mentionedStations(text) {
  return stationPatterns
    .filter(([, name, code]) =>
      [name, code].some((pattern) => {
        pattern.lastIndex = 0;
        return pattern.test(text);
      }),
    )
    .map(([code]) => code);
}

function alertScope(update) {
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

export function alertTargets(events) {
  const lines = new Map(),
    stations = new Map();
  function add(targets, codes, level) {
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

export function lineAlertLevel(code, alerts) {
  const line = lines.find((line) => line.code === code);
  const levels = [
    alerts.get(code),
    ...lines
      .filter((component) => line?.components?.includes(component.scheduleId))
      .map((component) => alerts.get(component.code)),
  ];
  if (levels.includes("warn")) return "warn";
  if (levels.includes("info")) return "info";
}
