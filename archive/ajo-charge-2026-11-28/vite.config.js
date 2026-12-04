import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// The site is three separate apps, each with its own page and bundle:
//   /         public website      web/index.html
//   /driver/  driver app          web/driver/index.html
//   /admin/   admin dashboard     web/admin/index.html
const APPS = ["driver", "admin"];

// Send in-app routes like /driver/crew to that app's index.html (the Python server does the same in production).
function appRoutes() {
  const rewrite = (req, _res, next) => {
    const path = (req.url || "").split("?")[0];
    for (const app of APPS) {
      const inApp = path === `/${app}` || path.startsWith(`/${app}/`);
      if (inApp && !path.slice(app.length + 2).includes(".")) {
        req.url = `/${app}/index.html`;
        break;
      }
    }
    next();
  };
  // Block bodies: if these hooks return a function, Vite runs it as a post-hook.
  return {
    name: "ajo-app-routes",
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  root: here("./web"),
  publicDir: here("./web/public"),
  plugins: [react(), appRoutes()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  build: {
    outDir: here("./dist"),
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        site: here("./web/index.html"),
        driver: here("./web/driver/index.html"),
        admin: here("./web/admin/index.html"),
      },
    },
  },
});
