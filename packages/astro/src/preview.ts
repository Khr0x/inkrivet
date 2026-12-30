import type { Backend } from "@inkrivet/client";
import { toManifest } from "@inkrivet/sdk";
import type { Registry } from "./registry.ts";
import { type Resolved, assertRenderable, complete, fromEnvironment } from "./resolve.ts";

/** The part of `Astro` in use. */
interface Context {
  request: Request;
  response: { headers: Headers };
}

const HEADERS = {
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  // Only visible inside the panel. No scripts: neither analytics nor submissions while
  // editing, and nothing in the content can act with the editor's session.
  "content-security-policy":
    "script-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
};

/** Page of the draft, or of a release with `?release=12`, maybe in `?language=es`, for whoever has the panel session. */
export async function resolvePreview(
  astro: Context,
  registry: Registry,
  pageId: string,
  backend: Backend = fromEnvironment(),
): Promise<Resolved> {
  const session = astro.request.headers.get("cookie")?.match(/(?:^|;\s*)(__Host-inkrivet=[^;]+)/)?.[1];
  if (!session) return signedOut();
  try {
    // The other cookies belong to the customer's site.
    const query = new URL(astro.request.url).searchParams;
    const release = Number(query.get("release"));
    const result = await backend.preview(pageId, session, {
      release: release > 0 ? release : undefined,
      language: query.get("language") ?? undefined,
    });
    if (result.kind === "signedOut") return signedOut();
    if (result.kind === "notFound") return message(404, "notFound", "This page is not in this version.");
    const expected = toManifest(registry.site).manifestId;
    if (result.manifestId !== expected) {
      throw new Error(`the backend uses manifest ${result.manifestId} and the web uses ${expected}`);
    }
    assertRenderable(result.page, registry);
    for (const [name, value] of Object.entries(HEADERS)) astro.response.headers.set(name, value);
    return { kind: "page", model: complete(result.page, registry.site) };
  } catch (error) {
    console.error("inkrivet:", error);
    return message(503, "unavailable", "The preview is not available. Your changes are not lost.");
  }
}

const signedOut = () => message(401, "signedOut", "Sign in to the panel to see the draft.");

/** The panel recognizes the reason by the attribute. */
const message = (status: number, reason: string, text: string): Resolved => ({
  kind: "response",
  response: new Response(
    `<!doctype html><html lang="en" data-cms-preview="${reason}"><meta charset="utf-8"><title>Preview</title>
<body style="font:1rem/1.5 system-ui;color:#67676f;display:grid;place-content:center;min-height:90vh;margin:0;padding:1.5rem;text-align:center"><p>${text}</p>`,
    { status, headers: { ...HEADERS, "content-type": "text/html; charset=utf-8" } },
  ),
});
