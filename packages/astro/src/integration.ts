import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";

interface Options {
  /** File that exports the registry, relative to the project root. */
  registry?: string;
}

/**
 * Mounts the panel at `/admin` and the draft preview at `/_cms/preview`. Adds nothing to
 * the public pages.
 */
export default function inkrivet({ registry = "./src/cms/registry.ts" }: Options = {}): AstroIntegration {
  return {
    name: "@inkrivet/astro",
    hooks: {
      async "astro:config:setup"({ command, config, injectRoute, updateConfig }) {
        const file = fileURLToPath(new URL(registry, config.root));
        if (!existsSync(file)) throw new Error(`InkRivet cannot find the block registry at ${file}`);
        updateConfig({ vite: { resolve: { alias: { "virtual:inkrivet/registry": file } } } });
        injectRoute({
          pattern: "/_cms/preview/[pageId]",
          entrypoint: "@inkrivet/astro/preview.astro",
          prerender: false,
        });
        injectRoute({
          pattern: "/admin/[...path]",
          entrypoint: "@inkrivet/astro/admin.astro",
          prerender: false,
        });
        const { default: tailwind } = await import("@tailwindcss/vite");
        // Prepared beforehand: if Vite discovers them when the panel opens, it reloads halfway.
        const include = [
          "@dnd-kit/core",
          "@dnd-kit/sortable",
          "cn",
          "lucide-react",
          "react",
          "react-dom",
          "react-dom/client",
          "react/jsx-dev-runtime",
          "sonner",
          "zustand",
          "@inkrivet/ui > class-variance-authority",
          "@inkrivet/ui > cmdk",
          "@inkrivet/ui > radix-ui",
          "@inkrivet/client > openapi-fetch",
          "@inkrivet/editor > zustand/vanilla",
          "@inkrivet/sdk > zod",
        ].map((name) => `@inkrivet/astro > @inkrivet/admin > ${name}`);
        updateConfig({ vite: { plugins: [tailwind()], optimizeDeps: { include } } });

        // In production, the server's proxy sends these routes to Rust.
        const target = process.env.INKRIVET_INTERNAL_URL;
        if (command === "dev" && target) {
          updateConfig({
            vite: { server: { proxy: { "/_cms/api": target, "/_cms/media": target, "/api/forms": target } } },
          });
        }
      },
    },
  };
}
