import node from "@astrojs/node";
import inkrivet from "@inkrivet/astro";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://loma.example",
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [inkrivet()],
  // `resolvePublicPage` takes care of trailing slashes.
  trailingSlash: "ignore",
  vite: {
    build: {
      // The styles of the site go in its HTML: one request less before anything is seen.
      assetsInlineLimit: (file, content) => (file.endsWith(".css") ? content.length < 16_384 : undefined),
    },
  },
});
