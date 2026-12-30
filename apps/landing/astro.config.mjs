import node from "@astrojs/node";
import inkrivet from "@inkrivet/astro";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://cronda.example",
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [inkrivet()],
  // `resolvePublicPage` takes care of trailing slashes.
  trailingSlash: "ignore",
});
