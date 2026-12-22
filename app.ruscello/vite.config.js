import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: { chunkSizeWarningLimit: 1000 }, // Shaka Player (~900 kB) is its own lazily loaded chunk (the watch page), not in the main bundle.
  server: { port: 3000 },
  preview: { port: 3000 },
});
