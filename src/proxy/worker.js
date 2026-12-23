// Preserve: Keep the server as simple as possible, just being a proxy with
// allowlist patterns.
async function forward(url, request) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  try {
    const timeout = AbortSignal.timeout(proxyRequestTimeoutMs);
    const upstream = await fetch(url, {
      headers: { Accept: request.headers.get("Accept") || "*/*" },
      signal: request.signal
        ? AbortSignal.any([request.signal, timeout])
        : timeout,
    });
    const type = upstream.headers.get("Content-Type");
    if (type) headers["Content-Type"] = type;
    const body = [204, 205, 304].includes(upstream.status)
      ? null
      : await upstream.arrayBuffer();
    return new Response(body, { headers, status: upstream.status });
  } catch (error) {
    if (!request.signal?.aborted)
      console.error("Proxy request failed:", error.message);
    return new Response("Upstream request failed", { headers, status: 502 });
  }
}

export default {
  async fetch(request) {
    const { pathname: path, search } = new URL(request.url);
    if (Object.hasOwn(allowlist, path)) {
      if (request.method !== "GET")
        return new Response(null, { headers: { Allow: "GET" }, status: 405 });
      return forward(allowlist[path] + search, request);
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
