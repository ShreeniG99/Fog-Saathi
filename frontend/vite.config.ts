import { defineConfig } from "vite";

// Root is frontend/. The local server (backend/local/server.ts) serves dist/site.
export default defineConfig({
  esbuild: { jsx: "automatic" },
  build: {
    outDir: "../dist/site",
    emptyOutDir: true,
    target: "es2020",
  },
  server: {
    fs: { allow: [".."] },
  },
});
