import type { AlertEvent } from "../../transit/alerts.ts";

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
