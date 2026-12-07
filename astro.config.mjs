import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import icon from "astro-icon";

// Seiten, die nur intern geteilt werden oder nur für Admins sind: nicht in die Sitemap
const NICHT_IN_SITEMAP = ["/winter-americano", "/abmelden", "/admin"];

// Lokal: /api/events an den Worker „pcf-events“ (cd events && npm run dev, Port 8787) weiterleiten.
// In production hängt der Worker selbst an /api/events/* der Domain (events/wrangler.jsonc).
const EVENTS_PROXY = { "/api/events": { target: "http://localhost:8787", changeOrigin: false } };

// https://astro.build/config
export default defineConfig({
  site: "https://www.padelclub-freiburg.de",
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !NICHT_IN_SITEMAP.some((pfad) => new URL(page).pathname.startsWith(pfad)),
    }),
    icon(),
  ],
  vite: {
    plugins: [tailwindcss()],
    // Nur der Dev-Server (npm run dev) nutzt den Proxy; astro preview leitet ihn nicht weiter.
    server: { proxy: EVENTS_PROXY },
  },
});
