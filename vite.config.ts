import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { feudal3dPracticePlugin } from "./vite-feudal3d-practice";
import { feudal3dSketchLogPlugin } from "./vite-feudal3d-sketch-log";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: projectRoot,
  plugins: [react(), feudal3dPracticePlugin(), feudal3dSketchLogPlugin()],
  server: {
    host: true,
    port: 5183,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      "/api/sw-command-bridge": {
        target: "http://127.0.0.1:8789",
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/api\/sw-command-bridge/, "") || "/",
      },
      "/api": {
        target: "http://127.0.0.1:8794",
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: true,
    port: 5183,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8794",
        changeOrigin: true,
      },
    },
  },
});
