import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const branch = "refs/heads/gh-pages";
const [previous] = git("ls-remote", "origin", branch).split("\t");
if (previous) git("fetch", "--no-write-fetch-head", "origin", branch);

await writeFile("dist/client/.nojekyll", "");
// Stage the static site in its own index without touching the current checkout.
const env = { ...process.env, GIT_INDEX_FILE: resolve("dist/pages.index") };
execFileSync("git", ["--work-tree=dist/client", "add", "-f", "-A", "."], {
  env,
});
const tree = execFileSync("git", ["write-tree"], {
  encoding: "utf8",
  env,
}).trim();
if (previous && tree === git("rev-parse", previous + "^{tree}")) {
  console.log("GitHub Pages is already up to date.");
} else {
  const parent = previous ? ["-p", previous] : [];
  const commit = git(
    "commit-tree",
    tree,
    ...parent,
    "-m",
    "Deploy PATH Board to GitHub Pages",
  );
  execFileSync("git", ["push", "origin", commit + ":" + branch], {
    stdio: "inherit",
  });
}
