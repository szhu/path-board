const ridePath = "https://www.panynj.gov/bin/portauthority/ridepath.json";
const freshnessLimit = 4 * 60_000;
let snapshot;
let inFlight;

function parseStation(station, now) {
  if (!Array.isArray(station?.destinations)) return null;
  const departures = [];
  let updatedAt = 0;
  for (const direction of station.destinations) {
    for (const message of direction.messages ?? []) {
      const { headSign, secondsToArrival, lastUpdated, lineColor, target } =
        message;
      const updated = Date.parse(lastUpdated);
      if (!Number.isFinite(updated) || updated > now + 30_000) continue;
      updatedAt = Math.max(updated, updatedAt);
      const seconds = Number(secondsToArrival);
      if (
        updated < now - freshnessLimit ||
        !headSign ||
        secondsToArrival == null ||
        secondsToArrival === "" ||
        !Number.isFinite(seconds) ||
        seconds < 0
      )
        continue;
      departures.push({
        arrivesAt: updated + seconds * 1000,
        color: /^[0-9a-f]{6}$/i.test(lineColor) ? "#" + lineColor : null,
        expiresAt: updated + Math.max(65, seconds + 25) * 1000,
        name: headSign,
        target,
      });
    }
  }
  departures.sort((a, b) => a.arrivesAt - b.arrivesAt);
  return { departures, updatedAt };
}

async function poll() {
  const response = await fetch(ridePath, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(7500),
  });
  if (!response.ok) throw new Error("PATH feed returned " + response.status);
  const feed = await response.json();
  if (!Array.isArray(feed.results)) throw new Error("Invalid PATH response");
  const checkedAt = Date.now();
  const stations = Object.fromEntries(
    stationCodes.map((code) => [
      code,
      parseStation(
        feed.results.find((station) => station.consideredStation === code),
        checkedAt,
      ),
    ]),
  );
  if (!Object.values(stations).some(Boolean))
    throw new Error("Stations missing from PATH response");
  snapshot = { checkedAt, stations };
  return snapshot;
}

async function getDepartureResponse() {
  if (snapshot && Date.now() - snapshot.checkedAt < 12_000) {
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  }
  inFlight ??= poll().finally(() => {
    inFlight = undefined;
  });
  try {
    return Response.json(await inFlight, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error(error.message);
    return Response.json(
      { error: "Live feed unavailable" },
      {
        headers: { "Cache-Control": "no-store" },
        status: 502,
      },
    );
  }
}

let recentAlerts;
let alertsRequest;

async function pollAlerts() {
  const url = "https://www.panynj.gov/bin/portauthority/alerts?agency=PATH";
  const response = await fetch(url, { signal: AbortSignal.timeout(7500) });
  if (!response.ok) throw new Error("Alerts unavailable");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Invalid alerts feed");
  const notices = rows.map((row) => {
    const message = row?.SentMessage?.trim();
    if (!message) throw new Error("Missing alert message");
    const timestamp = Number(row.sentdate2?.match(/\d+/)?.[0]) || 0;
    return { message, timestamp };
  });
  recentAlerts = { checkedAt: Date.now(), notices };
}

async function getAlerts() {
  const headers = { "Cache-Control": "no-store" };
  try {
    if (!recentAlerts || Date.now() - recentAlerts.checkedAt >= 60_000) {
      alertsRequest ??= pollAlerts().finally(() => {
        alertsRequest = undefined;
      });
      await alertsRequest;
    }
    return Response.json(recentAlerts, { headers });
  } catch {
    return Response.json(
      { error: "Alerts unavailable" },
      { headers, status: 502 },
    );
  }
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/api/alerts") return getAlerts();
    if (path === "/api/departures") return getDepartureResponse();
    if (!Object.hasOwn(assets, path))
      return new Response("Not found", { status: 404 });
    const { body, type, binary } = assets[path];
    const payload = binary
      ? Uint8Array.from(atob(body), (character) => character.charCodeAt(0))
      : body;
    return new Response(payload, {
      headers: { "Content-Type": binary ? type : type + "; charset=utf-8" },
    });
  },
};
