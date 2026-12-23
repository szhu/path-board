import { timeZone } from "../transit/path.ts";

const timeOptions: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
  timeZone,
};

export const timeFormat = new Intl.DateTimeFormat("en-US", timeOptions);

export const clockFormat = new Intl.DateTimeFormat("en-US", {
  ...timeOptions,
  second: "2-digit",
});

export function routeFill(color: string) {
  const parts = color.split(",");
  return parts.length === 1
    ? color
    : "linear-gradient(90deg, " +
        parts
          .map(
            (part, i) =>
              part +
              " " +
              (100 * i) / parts.length +
              "% " +
              (100 * (i + 1)) / parts.length +
              "%",
          )
          .join(", ") +
        ")";
}
