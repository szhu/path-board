import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { emptyOutDir: true, outDir: "../dist/client", target: "es2022" },
  root: "src",
});
