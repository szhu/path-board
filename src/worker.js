// Preserve: Keep the server as simple as possible, just being a proxy with
// allowlist patterns.
const feeds = {
  "/api/alerts": "https://www.panynj.gov/bin/portauthority/alerts?agency=PATH",
  "/api/departures": "https://www.panynj.gov/bin/portauthority/ridepath.json",
  "/api/schedule": "https://www.panynj.gov/content/dam/path/gtfs/PATH_GTFS.zip",
};

async function proxyFeed(url) {
  const zip = url.endsWith(".zip");
  const headers = { "Cache-Control": "no-store" };
  try {
    const upstream = await fetch(url, {
      headers: { Accept: zip ? "application/zip" : "application/json" },
      signal: AbortSignal.timeout(7500),
    });
    if (!upstream.ok) throw new Error("PATH returned " + upstream.status);
    return new Response(
      zip ? await upstream.arrayBuffer() : await upstream.text(),
      {
        headers: {
          ...headers,
          "Content-Type": zip ? "application/zip" : "application/json",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    console.error("PATH proxy request failed:", error.message);
    return Response.json(
      { error: "PATH feed unavailable" },
      { headers, status: 502 },
    );
  }
}

export default {
  async fetch(request) {
    const { pathname: path, search } = new URL(request.url);
    if (Object.hasOwn(feeds, path) && !search) {
      if (request.method !== "GET")
        return new Response(null, { headers: { Allow: "GET" }, status: 405 });
      return proxyFeed(feeds[path]);
    }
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
