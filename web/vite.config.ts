import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // While developing: npm run dev, with the server from ./gradlew bootTestRun behind it.
  server: {
    proxy: { "/api": "http://localhost:8090", "/live": { target: "ws://localhost:8090", ws: true } },
  },
  // Our security rules forbid files that are built into the style sheet.
  build: { chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
  test: { environment: "jsdom" },
});
