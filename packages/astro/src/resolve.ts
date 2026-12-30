import { type Backend, type PublicPage, createBackend } from "@inkrivet/client";
import { type Column, type Piece, type Site, languageAt, pathIn, toManifest } from "@inkrivet/sdk";
import type { Registry } from "./registry.ts";
import { isSpoken, wordsIn } from "./words.ts";

export type Resolved = { kind: "page"; model: PublicPage } | { kind: "response"; response: Response };

/** The part of `Astro` in use. */
interface Context {
  url: URL;
  response: { headers: Headers };
}

const PATH = /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/;

/**
 * Resolves the current URL against the active release. If there is no page to compose, it
 * brings the response ready: 404, redirect or service unavailable.
 */
export async function resolvePublicPage(
  astro: Context,
  registry: Registry,
  backend: Backend = fromEnvironment(),
): Promise<Resolved> {
  const { pathname, search } = astro.url;
  if (!PATH.test(pathname)) {
    const path = pathname.replace(/\/+$/, "");
    // Checked before redirecting: `//other.example/` would lead outside the site.
    return respond(path && PATH.test(path) ? redirect(path + search) : notFound());
  }

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { activeRevision, manifestId } = await backend.live();
      const expected = toManifest(registry.site).manifestId;
      if (manifestId !== expected) {
        throw new Error(`the backend uses manifest ${manifestId} and the web uses ${expected}`);
      }
      const result = await backend.page(activeRevision, pathname);
      switch (result.kind) {
        case "page":
          assertRenderable(result, registry);
          // The browser always revalidates; a cache per URL would ignore the revision.
          astro.response.headers.set("cache-control", "private, no-cache");
          return { kind: "page", model: complete(result, registry.site) };
        case "redirect":
          return respond(redirect(result.location + search));
        case "notFound":
          return respond(notFound());
        case "gone": // The revision was dropped between both queries: start again.
      }
    }
    throw new Error("the active revision changed twice in a row");
  } catch (error) {
    // Never disguised as a 404: search engines would drop pages that exist.
    console.error("inkrivet:", error);
    return respond(unavailable(languageAt(pathname)));
  }
}

/** An old release may use something the current code no longer has. */
export function assertRenderable(page: PublicPage, registry: Registry) {
  if (!Object.hasOwn(registry.layouts, page.layout)) throw new Error(`layout ${page.layout} is missing`);
  for (const { type, version } of page.blocks) {
    const known = registry.site.blocks.some((b) => b.type === type && b.version === version);
    if (!known || !Object.hasOwn(registry.blocks, type)) {
      throw new Error(`the component of ${type}@${version} is missing`);
    }
  }
}

type Fields = Site["blocks"][number]["fields"];

/**
 * Components expect all their fields. A draft may be half done, and what was published
 * before a style option existed does not have it.
 */
export function complete(page: PublicPage, site: Site): PublicPage {
  const blocks = page.blocks.map((block) => {
    const { fields } = site.blocks.find(({ type, version }) => type === block.type && version === block.version)!;
    return { ...block, props: fill(fields, block.props, site) };
  });
  return { ...page, style: completeStyle(site, page.style), blocks };
}

const completeStyle = (site: Site, chosen: PublicPage["style"]) =>
  fill(site.style ?? {}, chosen, site) as PublicPage["style"];

/** What a page shares with the rest of the site. */
export type Around = Pick<PublicPage, "style" | "language" | "home">;

/**
 * How the site looks now and in which language, for pages that do not come from the CMS, such
 * as the 404. `path` is the address that was asked for. It never fails: without an answer, it is
 * how the site looks at first.
 */
export async function siteAround(site: Site, path: string, backend?: Backend): Promise<Around> {
  try {
    const source = backend ?? fromEnvironment();
    const { activeRevision, manifestId } = await source.live();
    if (manifestId === toManifest(site).manifestId) {
      // The site may not have that language, or visitors may not see it yet.
      for (const home of new Set([pathIn("/", languageAt(path)), "/"])) {
        const page = await source.page(activeRevision, home);
        if (page.kind !== "page") continue;
        return { style: completeStyle(site, page.style), language: page.language, home: page.home };
      }
    }
  } catch (error) {
    console.error("inkrivet:", error);
  }
  return { style: completeStyle(site, {}), language: "en", home: "/" };
}

function fill(fields: Fields, props: Record<string, unknown>, site: Site): Record<string, unknown> {
  const filled = { ...props };
  for (const [name, { rule }] of Object.entries(fields)) {
    if (rule.kind === "list") {
      const items = (props[name] ?? []) as Record<string, unknown>[];
      filled[name] = items.map((item) => fill(rule.fields, item, site));
    } else if (rule.kind === "integer") filled[name] ??= Math.max(rule.min, 0);
    else if (rule.kind === "select") filled[name] ??= rule.options[0]?.value;
    else if (rule.kind === "questions") filled[name] ??= [];
    else if (rule.kind === "columns") {
      const columns = (props[name] ?? []) as Column[];
      const complete = (piece: Piece) => {
        const known = rule.pieces.find(({ type }) => type === piece.type);
        if (!known) throw new Error(`the site has no piece ${piece.type}`);
        return { ...piece, props: fill(known.fields, piece.props, site) };
      };
      filled[name] = columns.map((column) => ({ ...column, pieces: column.pieces.map(complete) }));
    } else if (rule.kind === "entries") {
      const { block } = site.collections?.find((collection) => collection.name === rule.collection) ?? {};
      const listed = (props[name] ?? []) as { href: string; props: Record<string, unknown> }[];
      filled[name] = listed.map((entry) => ({ ...entry, props: fill(block?.fields ?? {}, entry.props, site) }));
    } else filled[name] ??= "";
  }
  return filled;
}

let environment: Backend | undefined;

export function fromEnvironment(): Backend {
  if (environment) return environment;
  const { INKRIVET_INTERNAL_URL: url, INKRIVET_SERVICE_TOKEN: token } = process.env;
  if (!url || !token) {
    throw new Error("INKRIVET_INTERNAL_URL or INKRIVET_SERVICE_TOKEN is missing");
  }
  environment = createBackend({ url, token });
  return environment;
}

const respond = (response: Response): Resolved => ({ kind: "response", response });

// Without a body, Astro shows the project's 404 page.
const notFound = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });

const redirect = (location: string) =>
  new Response(null, { status: 301, headers: { location, "cache-control": "no-cache" } });

function unavailable(asked = "en") {
  // It could be `/faq`: only a language these words are in counts.
  const language = isSpoken(asked) ? asked : "en";
  const words = wordsIn(language);
  return new Response(
    `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${words.backSoon}</title>
<body style="font:1.125rem/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1.5rem">
<h1 style="font-size:1.75rem">${words.backSoon}</h1><p>${words.unavailable}</p>`,
    {
      status: 503,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "30" },
    },
  );
}
