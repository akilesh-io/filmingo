import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// `./dev.sh --ngrok` sets API_PROXY to the local API: the public ngrok address then serves the
// app and passes /api and /socket.io on to the API, so one tunnel is enough.
const apiProxy = process.env.API_PROXY;
const ngrokServer = apiProxy && {
  allowedHosts: [".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app", ".ngrok.dev", ".ngrok.io"],
  proxy: {
    "/api": apiProxy,
    "/socket.io": { target: apiProxy, ws: true },
  },
  hmr: { clientPort: 443 }, // the page is on https://<name>.ngrok…, not on Vite's port
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: { chunkSizeWarningLimit: 1000 }, // Shaka Player (~900 kB) is its own lazily loaded chunk (the watch page), not in the main bundle.
  server: { port: 3000, ...ngrokServer },
  preview: { port: 3000 },
});
