import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The dev server proxies to the API so the browser sees one origin, which keeps the Origin
// checks from docs/design.md honest in development too. It sends no CSP: the strict policy is
// the API server's, on the built page it serves, and Vite's own dev scripts are inline (#426).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:8900", changeOrigin: false },
    },
  },
});
