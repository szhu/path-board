import { glob, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname } from "node:path";

const contentTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
};

await rm("dist", { force: true, recursive: true });
const assets = {};
const clientFiles = glob(["index.html", "*.css", "**/*.js"], {
  cwd: "src",
  exclude: ["worker.js"],
});
for await (const file of clientFiles) {
  const name = file.replaceAll("\\", "/");
  const type = contentTypes[extname(name)];
  const body = await readFile("src/" + name, "utf8");
  const path = name === "index.html" ? "/" : "/" + name;
  assets[path] = { body, type };
}
await mkdir("dist/server", { recursive: true });
const worker = await readFile("src/worker.js", "utf8");
await writeFile(
  "dist/server/index.js",
  "const assets = " + JSON.stringify(assets) + ";\n" + worker,
);
