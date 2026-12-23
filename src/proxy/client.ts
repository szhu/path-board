export type ProxyConfig =
  | { mode: "auto" | "direct" | "same-origin" | "cors.dev" }
  | { mode: "custom"; template: string };

declare const __PATH_PROXY_CONFIG__: ProxyConfig;
const proxyConfig: ProxyConfig =
  typeof __PATH_PROXY_CONFIG__ === "undefined"
    ? { mode: "auto" }
    : __PATH_PROXY_CONFIG__;

// Preserve: The proxy rewrite should mostly be done in a function such that if
// this one shuts down and another one pops up tomorrow, we would only have to
// change that function.
export function proxyUrl(
  url: string,
  config: ProxyConfig = proxyConfig,
  hostname = Reflect.has(globalThis, "location")
    ? globalThis.location.hostname
    : "",
) {
  const sameOriginHost =
    /(^|\.)(chatgpt\.site|vercel\.app)$/.test(hostname) ||
    hostname === "localhost" ||
    hostname === "127.0.0.1";
  const mode =
    config.mode === "auto"
      ? sameOriginHost
        ? "same-origin"
        : "cors.dev"
      : config.mode;
  switch (mode) {
    case "direct":
      return url;
    // Preserve: Public inspection of how the app works should make it obvious
    // that this proxy is simply working mechanically and tells us exactly what
    // it is doing.
    case "same-origin": {
      const target = new URL(url);
      if (
        !["https:", "http:"].includes(target.protocol) ||
        target.username ||
        target.password
      ) {
        throw new Error("Expected an HTTP(S) URL without credentials");
      }
      return (
        "/proxy/" +
        target.protocol.slice(0, -1) +
        "/" +
        target.host +
        target.pathname +
        target.search
      );
    }
    case "cors.dev":
      return "https://proxy.cors.dev/?url=" + encodeURIComponent(url);
    case "custom":
      if (config.mode === "custom")
        return config.template.replace("{url}", encodeURIComponent(url));
      throw new Error("Invalid custom proxy");
    default:
      throw new Error("Unknown PATH proxy: " + mode);
  }
}

export function fetchViaProxy(url: string, options?: RequestInit) {
  return fetch(proxyUrl(url), options);
}

// Build an allowlist of exact upstream origins and paths, excluding query
// strings.
export function proxyRewrites(urls: string[]) {
  return Object.fromEntries(
    urls.map((url) => {
      const target = new URL(url);
      target.search = "";
      target.hash = "";
      return [proxyUrl(target.href, { mode: "same-origin" }), target.href];
    }),
  );
}
