import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_BASE ?? "/",
  plugins: [react()],
  server: {
    port: 12001,
    proxy: {
      "/api": "http://localhost:12000",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
