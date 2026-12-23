import { glob, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { build } from "vite";
import { constants } from "../src/constants.ts";
import { proxyRewrites } from "../src/proxy/client.ts";
import { feeds } from "../src/queries/feeds.ts";

const contentTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

const mode =
  process.env.PATH_PROXY ||
  (process.env.VERCEL === "1" ? "same-origin" : "auto");
if (!["auto", "direct", "same-origin", "cors.dev", "custom"].includes(mode)) {
  throw new Error("Invalid PATH_PROXY: " + mode);
}
const config = { mode };
if (mode === "custom") {
  const template = process.env.PATH_PROXY_TEMPLATE;
  if (
    !template ||
    !template.includes("{url}") ||
    new URL(template.replace("{url}", "example")).protocol !== "https:"
  ) {
    throw new Error(
      "PATH_PROXY_TEMPLATE must be an HTTPS URL containing {url}",
    );
  }
  config.template = template;
}
await rm("dist", { force: true, recursive: true });
await build({ define: { __PATH_PROXY_CONFIG__: JSON.stringify(config) } });
// Precache the complete build as one release.
//
// Preserve: Every new build is a new release, including a rebuild of the same
// source.
const serviceWorker = await readFile("src/offline/service-worker.js", "utf8");
const releasedAt = Date.now();
const files = (await Array.fromAsync(glob("**/*.*", { cwd: "dist/client" })))
  .map((file) => file.replaceAll("\\", "/"))
  .sort();
const appAssets = files.map((name) => (name === "index.html" ? "./" : name));
await writeFile(
  "dist/client/sw.js",
  "const releasedAt = " +
    JSON.stringify(releasedAt) +
    ";\nconst appAssets = " +
    JSON.stringify(appAssets) +
    ";\n" +
    serviceWorker,
);
const assets = {};
for (const name of [...files, "sw.js"]) {
  const type = contentTypes[extname(name)];
  if (!type) throw new Error("Unknown asset type: " + name);
  const binary = type === "image/png";
  const body = await readFile(
    "dist/client/" + name,
    binary ? "base64" : "utf8",
  );
  const path = name === "index.html" ? "/" : "/" + name;
  assets[path] = { binary, body, type };
}
await mkdir("dist/server", { recursive: true });
const worker = await readFile("src/proxy/worker.js", "utf8");
const allowlist = proxyRewrites(Object.values(feeds));
await writeFile(
  "dist/server/index.js",
  "const assets = " +
    JSON.stringify(assets) +
    ";\nconst allowlist = " +
    JSON.stringify(allowlist) +
    ";\nconst proxyRequestTimeoutMs = " +
    JSON.stringify(constants.proxyRequestTimeoutMs) +
    ";\n" +
    worker,
);
