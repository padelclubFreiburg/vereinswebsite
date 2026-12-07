import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import icon from "astro-icon";

// Seiten, die nur intern geteilt werden: nicht in die Sitemap
const NICHT_IN_SITEMAP = ["/winter-americano"];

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
  },
});
