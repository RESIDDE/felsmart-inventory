import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// One single-page app: the group dashboard (web/index.html). Pages like /sales are handled in the browser;
// Vite (while developing) and Vercel (when live, see vercel.json) answer them with index.html.
// The API is the Supabase Edge Function in supabase/functions/api (VITE_API_URL, see web/shared/lib/api.js).
export default defineConfig({
  root: here("./web"),
  publicDir: here("./web/public"),
  plugins: [react()],
  server: {
    port: 5173,
  },
  // the WebP encoder for Safari (web/shared/lib/webp.js) loads its .wasm itself; Vite must leave it as it is
  optimizeDeps: { exclude: ["@jsquash/webp"] },
  build: {
    outDir: here("./dist"),
    emptyOutDir: true,
  },
});
