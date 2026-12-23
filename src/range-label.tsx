import { stationNames } from "./stations.ts";

export function RangeLabel(props: { codes: string[]; idle?: string }) {
  const idle = props.idle === undefined ? "Choose a station" : props.idle;
  // Preserve: Separate stations with an en dash like a range, and only show the
  // ends of the range.
  const first = stationNames[props.codes[0] ?? ""] ?? idle;
  const range = props.codes.length > 1;
  const last = range ? stationNames[props.codes.at(-1) ?? ""] : "";
  return (
    <>
      <span>{first}</span>
      <span hidden={!range}>{range ? " – " : ""}</span>
      <span hidden={!last}>{last}</span>
    </>
  );
}
