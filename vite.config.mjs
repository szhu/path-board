import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { emptyOutDir: true, outDir: "../dist/client", target: "es2022" },
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  root: "src",
});
