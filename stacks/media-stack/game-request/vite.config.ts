import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist" },
  // `npm run dev:client` proxies the API to `npm run dev:server`.
  server: { proxy: { "/api": "http://localhost:8080" } },
});
