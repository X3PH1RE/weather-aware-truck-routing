/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Vitest gets its own cache. Sharing node_modules/.vite with a running dev server let the two
  // overwrite each other's pre-bundled dependencies, which showed up as the first test run after
  // an edit failing with "Invalid Chai property: toBeInTheDocument".
  cacheDir: process.env.VITEST ? "node_modules/.vitest-deps" : "node_modules/.vite",
  server: {
    proxy: { "/api": "http://localhost:8000" },
  },
  build: {
    chunkSizeWarningLimit: 1200, // maplibre-gl is large by nature
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    exclude: ["e2e/**", "node_modules/**"],
    // Process the matcher package through Vitest's own module graph. On Windows the same
    // package can otherwise load twice (drive letter case), leaving matchers on a stale `expect`.
    server: { deps: { inline: ["@testing-library/jest-dom"] } },
  },
});
