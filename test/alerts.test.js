import assert from "node:assert/strict";
import test from "node:test";
import { groupAlerts } from "../src/queries/query-alerts.ts";
import { alertTargets, lineAlertLevel } from "../src/transit/alerts.ts";
import {
  alertMessageParts,
  alertMessageText,
  alertTitle,
} from "../src/ui/alerts/format.ts";

function row(ebid, timestamp, state, subject, body = subject) {
  return {
    ebid,
    sentdate2: "/Date(" + timestamp + ")/",
    SentMessage: body,
    state,
    Subject: subject,
  };
}
test("event IDs group updates, latest explicit state decides the event", () => {
  const events = groupAlerts([
    row(
      1,
      100,
      "Open",
      "All service at Newport temporarily runs from 33 St-bound track",
    ),
    row(2, 200, "Closed", "14 St and 23 St service resumed"),
    row(1, 300, "Closed", "Newport normal service resumed"),
    row(3, 250, "Closed", "Newport normal service resumed"),
    row(4, 350, "Open", "NWK-WTC delayed"),
  ]);
  assert.equal(events.length, 4);
  assert.equal(events[1].id, "event:1");
  assert.equal(events[1].updates.length, 2);
  assert.equal(events[1].state, "Closed");
  assert.equal(events[1].level, "info");
  assert.equal(alertTargets(events).stations.get("NEW"), "info");
  assert.equal(alertTargets(events).stations.get("14S"), "info");
  assert.deepEqual([...alertTargets(events).lines], [["NWK-WTC", "warn"]]);
  assert.equal(alertTitle(events), "4 service alerts");
});
// Preserve: Store the original state and translate it to a level which is warn
// and info. Other can translate to info.
test("PATH state is preserved and only Open maps to warn", () => {
  const states = ["Open", "Closed", "Pending", "", null, { invalid: true }];
  const events = groupAlerts(
    states.map((state, index) =>
      row(index + 1, index + 1, state, "HOB-WTC delayed"),
    ),
  );
  for (const [index, state] of states.entries()) {
    const event = events.find((event) => event.id === "event:" + (index + 1));
    assert.deepEqual(event.state, state);
    assert.deepEqual(event.updates[0].state, state);
    assert.equal(event.level, state === "Open" ? "warn" : "info");
    assert.equal(alertTargets([event]).lines.get("HOB-WTC"), event.level);
  }
  assert.equal(alertTargets(events).lines.get("HOB-WTC"), "warn");
});

// Preserve: The service alert should show the lines running through that
// station as dots.
test("station alert adds context lines but no line-wide warning", () => {
  const events = groupAlerts([
    row(
      1,
      100,
      "Open",
      "All service at Newport temporarily runs from 33 St-bound track",
    ),
  ]);
  assert.deepEqual(events[0].stationCodes, ["NEW"]);
  assert.deepEqual(events[0].relatedLines, ["HOB-WTC", "JSQ-33S"]);
  assert.deepEqual([...alertTargets(events).stations], [["NEW", "warn"]]);
  assert.deepEqual([...alertTargets(events).lines], []);
});
test("station names and direction references use the shared definitions", () => {
  const events = groupAlerts([
    row(
      1,
      100,
      "Open",
      "All 14 St and 23 St Service Temporarily Running From NJ-Bound Track",
    ),
    row(2, 101, "Open", "WTC platform changed"),
    row(3, 102, "Open", "Service at Harrison from WTC-bound track"),
  ]);
  assert.deepEqual(events.find((e) => e.id === "event:1").stationCodes, [
    "14S",
    "23S",
  ]);
  assert.deepEqual(events.find((e) => e.id === "event:2").stationCodes, [
    "WTC",
  ]);
  assert.deepEqual(events.find((e) => e.id === "event:3").stationCodes, [
    "HAR",
  ]);
});
test("alert timestamps require the published PATH date format", () => {
  const timestamp = 123_456_789;
  const values = [
    ["/Date(" + timestamp + ")/", timestamp],
    [String(timestamp), 0],
    [timestamp, 0],
    ["invalid " + timestamp, 0],
    ["/Date(" + timestamp + ")/ extra", 0],
    ["/Date(99999999999999999)/", 0],
    [null, 0],
  ];
  for (const [sentdate2, expected] of values) {
    const [event] = groupAlerts([
      { sentdate2, SentMessage: "HOB-WTC delayed" },
    ]);
    assert.equal(event.updates[0].timestamp, expected);
  }
});

// Preserve: Linkify links in service alerts.
test("alert links preserve the message and exclude surrounding punctuation", () => {
  const message =
    "Alternate travel: https://www.panynj.gov/path_alt. (http://example.com/a(b))";
  const parts = alertMessageParts(message);
  assert.equal(parts.map((part) => part.text).join(""), message);
  assert.deepEqual(
    parts.filter((part) => part.href),
    [
      {
        href: "https://www.panynj.gov/path_alt",
        text: "https://www.panynj.gov/path_alt",
      },
      { href: "http://example.com/a(b)", text: "http://example.com/a(b)" },
    ],
  );
  const plain = "Call 800-234-PATH or see <script> and javascript:alert(1).";
  assert.deepEqual(alertMessageParts(plain), [{ text: plain }]);
  const invalid = "https:// and https://user:password@example.com/";
  assert.deepEqual(alertMessageParts(invalid), [{ text: invalid }]);
});

test("only a duplicate displayed timestamp is removed from an alert message", () => {
  const message = "07:17 PM: NWK-WTC resuming normal service.";
  assert.equal(
    alertMessageText(message, "7:17 PM"),
    "NWK-WTC resuming normal service.",
  );
  assert.equal(
    alertMessageText(message, "7:17\u202fPM"),
    "NWK-WTC resuming normal service.",
  );
  assert.equal(alertMessageText(message, "7:18 PM"), message);
  assert.equal(alertMessageText(message, "7:17 AM"), message);
  assert.equal(alertMessageText(message, null), message);
  assert.equal(
    alertMessageText("Service resumes at 7:17 PM.", "7:17 PM"),
    "Service resumes at 7:17 PM.",
  );
  assert.equal(
    alertMessageText("07:17 pm:NWK-WTC delayed.", "7:17 PM"),
    "NWK-WTC delayed.",
  );
});

// Preserve: Have the service thing just be N (or No) service alerts but
// counting events and not updates.
test("titles count only events, with correct empty and plural states", () => {
  assert.equal(alertTitle([]), "No service alerts");
  assert.equal(
    alertTitle([{ level: "info" }, { level: "info" }]),
    "2 service alerts",
  );
  assert.equal(
    alertTitle([
      { level: "warn" },
      { level: "warn" },
      { level: "warn" },
      { level: "info" },
      { level: "info" },
    ]),
    "5 service alerts",
  );
  assert.equal(alertTitle([{ level: "warn" }]), "1 service alert");
});
test("missing IDs remain separate, text cannot mark an event resolved", () => {
  const events = groupAlerts([
    { SentMessage: "Normal service resumed", state: "Open" },
    { SentMessage: "Normal service resumed", state: "Open" },
  ]);
  assert.equal(events.length, 2);
  assert.equal(alertTitle(events), "2 service alerts");
});

// Preserve: I need the departure board ones badged with the most active service
// icon that applies.
test("warning alerts win over informational alerts independently for each line or station", () => {
  const events = groupAlerts([
    row(1, 100, "Open", "HOB-WTC delayed"),
    row(2, 200, "Closed", "Weekend service: HOB-WTC, NWK-WTC"),
    row(3, 300, "Closed", "Newport normal service resumed"),
    row(4, 400, "Open", "Newport track adjustment"),
    row(5, 500, "Closed", "14 St track adjustment"),
  ]);
  for (const ordered of [events, [...events].reverse()]) {
    const { lines, stations } = alertTargets(ordered);
    assert.equal(lines.get("HOB-WTC"), "warn");
    assert.equal(lines.get("NWK-WTC"), "info");
    assert.equal(stations.get("NEW"), "warn");
    assert.equal(stations.get("14S"), "info");
    assert.equal(lines.has("JSQ-33S"), false);
  }
});

test("33rd is an explicit alias for 33rd Street in alert route codes", () => {
  const [ordinary, combined] = groupAlerts([
    row(1, 200, "Open", "JSQ-33rd, HOB-33rd delayed"),
    row(2, 100, "Open", "JSQ-33rd via HOB delayed"),
  ]);
  assert.deepEqual(ordinary.lineCodes, ["JSQ-33S", "HOB-33S"]);
  assert.deepEqual(combined.lineCodes, ["JSQ-33S VIA HOB"]);
});

test("overnight station closures show only constituent line markers", () => {
  const events = groupAlerts([
    row(
      1,
      100,
      "Closed",
      "9 St Station and 23 St Station Overnight Advisory",
      "9 St and 23 St stations close every night. Please use Christopher St, 14 St, or 33 St stations instead.",
    ),
  ]);
  assert.deepEqual(events[0].stationCodes, ["09S", "23S"]);
  assert.deepEqual(events[0].relatedLines, ["JSQ-33S", "HOB-33S"]);
  assert.deepEqual(
    [...alertTargets(events).stations],
    [
      ["09S", "info"],
      ["23S", "info"],
    ],
  );
  assert.equal(alertTargets(events).lines.size, 0);
});

test("combined services inherit alerts from either constituent without synthetic targets", () => {
  for (const code of ["JSQ-33S", "HOB-33S"]) {
    const events = groupAlerts([row(1, 100, "Open", code + " delayed")]);
    const { lines } = alertTargets(events);
    assert.deepEqual(events[0].relatedLines, [code]);
    assert.equal(lines.has("JSQ-33S VIA HOB"), false);
    assert.equal(lineAlertLevel("JSQ-33S VIA HOB", lines), "warn");
  }
});

test("combined service alerts retain direct scope and warning level wins", () => {
  const events = groupAlerts([
    row(1, 100, "Closed", "JSQ-33 via HOB resuming normal service"),
    row(2, 200, "Open", "HOB-33 delayed"),
  ]);
  const { lines } = alertTargets(events);
  assert.equal(lines.get("JSQ-33S VIA HOB"), "info");
  assert.equal(lineAlertLevel("JSQ-33S VIA HOB", lines), "warn");
  assert.equal(lineAlertLevel("JSQ-33S", lines), undefined);
  assert.deepEqual(
    events.find((event) => event.id === "event:1").relatedLines,
    ["JSQ-33S VIA HOB"],
  );
});

test("a combined service does not inherit alerts from unrelated lines", () => {
  const { lines } = alertTargets(
    groupAlerts([row(1, 100, "Open", "HOB-WTC delayed")]),
  );
  assert.equal(lineAlertLevel("JSQ-33S VIA HOB", lines), undefined);
});

test("malformed alert entries do not discard usable updates or explicit lifecycle states", () => {
  const events = groupAlerts([
    row(1, 100, "Open", "Newport track adjustment"),
    { ...row(1, 200, "Closed", ""), SentMessage: null },
    null,
    {
      sentdate2: {},
      SentMessage: 123,
      state: {},
      Subject: [],
      TemplateName: [],
    },
    { sentdate2: "invalid", SentMessage: "HOB-WTC delayed", state: "Open" },
  ]);
  assert.equal(events.length, 2);
  assert.equal(events[0].state, "Closed");
  assert.equal(events[0].level, "info");
  assert.equal(events[0].updates[0].message, "?");
  assert.equal(alertTargets(events).stations.get("NEW"), "info");
  assert.equal(events[1].updates[0].timestamp, 0);
  assert.equal(alertTargets(events).lines.get("HOB-WTC"), "warn");
});

test("invalid IDs and missing IDs cannot accidentally merge separate updates", () => {
  const events = groupAlerts([
    { messageid: 1, SentMessage: "First" },
    { ebid: {}, SentMessage: "Second" },
    { ebid: [], messageid: {}, SentMessage: "Third" },
  ]);
  assert.equal(events.length, 3);
  assert.equal(new Set(events.map((event) => event.id)).size, 3);
});

test("an empty alert list is valid but a wholly unusable response is not", () => {
  assert.deepEqual(groupAlerts([]), []);
  assert.throws(
    () => groupAlerts([null, {}, { SentMessage: {} }]),
    /No usable alerts/,
  );
  assert.throws(() => groupAlerts({}), /Invalid alerts feed/);
});
