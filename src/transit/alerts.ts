import { alertStationAliases } from "./path.ts";
import { lines, stationEntries } from "./stations.ts";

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

export function alertScope(update: AlertUpdate) {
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
