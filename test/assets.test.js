import assert from "node:assert/strict";
import { glob, mkdir, readFile, writeFile } from "node:fs/promises";
import test from "node:test";

await mkdir("dist/client", { recursive: true });
await writeFile("dist/client/obsolete.png", "");
await import("../build.mjs");
const { default: worker } = await import("../dist/server/index.js");

test("a rebuild removes obsolete assets", async () => {
  await assert.rejects(readFile("dist/client/obsolete.png"), {
    code: "ENOENT",
  });
});

test("the Worker and static build serve the same app and install assets", async () => {
  const get = (path) =>
    worker.fetch(new Request(new URL(path, "https://example.invalid/")));
  const files = new Set();
  for await (const file of glob("**/*.*", { cwd: "dist/client" })) {
    files.add(file.replaceAll("\\", "/"));
  }
  assert(!files.has("worker.js"));
  assert(!files.has("icon.svg"));
  for await (const file of glob("**/*.js", {
    cwd: "src",
    exclude: ["worker.js"],
  })) {
    assert(files.has(file.replaceAll("\\", "/")), file);
  }
  const html = await readFile("dist/client/index.html", "utf8");
  for (const [, path] of html.matchAll(/(?:href|src)="\.\/([^"]+)"/g))
    assert(files.has(path), path);
  const manifest = JSON.parse(
    await readFile("dist/client/manifest.webmanifest", "utf8"),
  );
  for (const file of files) {
    const response = await get(file === "index.html" ? "/" : file);
    assert.equal(response.status, 200, file);
    assert.deepEqual(
      Buffer.from(await response.arrayBuffer()),
      await readFile("dist/client/" + file),
    );
  }
  for (const { src, sizes } of manifest.icons) {
    const png = await readFile("dist/client/" + src);
    const size = Number(sizes.split("x")[0]);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});
