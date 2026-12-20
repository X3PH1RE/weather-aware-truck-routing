/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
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
