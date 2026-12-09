import { glob, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { stationNames } from "./src/stations.js";

const contentTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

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
  const body = await readFile("src/" + name, binary ? "base64" : "utf8");
  const path = name === "index.html" ? "/" : "/" + name;
  assets[path] = { binary, body, type };
}
await mkdir("dist/server", { recursive: true });
const worker = await readFile("src/worker.js", "utf8");
const stations =
  "const stationCodes = " + JSON.stringify(Object.keys(stationNames)) + ";\n";
await writeFile(
  "dist/server/index.js",
  "const assets = " + JSON.stringify(assets) + ";\n" + stations + worker,
);
