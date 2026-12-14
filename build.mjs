import { glob, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname } from "node:path";
import { constants } from "./src/constants.js";
import { feeds } from "./src/data/feeds.js";
import { proxyRewrites } from "./src/proxy.js";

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
const assets = {};
const clientFiles = glob(
  ["index.html", "manifest.webmanifest", "icon-*.png", "*.css", "**/*.js"],
  { cwd: "src", exclude: ["worker.js"] },
);
for await (const file of clientFiles) {
  const name = file.replaceAll("\\", "/");
  const type = contentTypes[extname(name)];
  const binary = type === "image/png";
  const body =
    name === "proxy-config.js"
      ? "export default " + JSON.stringify(config) + ";\n"
      : await readFile("src/" + name, binary ? "base64" : "utf8");
  const path = name === "index.html" ? "/" : "/" + name;
  assets[path] = { binary, body, type };
  const destination = "dist/client/" + name;
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, body, binary ? "base64" : "utf8");
}
await mkdir("dist/server", { recursive: true });
const worker = await readFile("src/worker.js", "utf8");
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
