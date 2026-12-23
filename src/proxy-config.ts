export type ProxyConfig =
  | { mode: "auto" | "direct" | "same-origin" | "cors.dev" }
  | { mode: "custom"; template: string };

declare const __PATH_PROXY_CONFIG__: ProxyConfig;
const proxyConfig: ProxyConfig =
  typeof __PATH_PROXY_CONFIG__ === "undefined"
    ? { mode: "auto" }
    : __PATH_PROXY_CONFIG__;

export default proxyConfig;
