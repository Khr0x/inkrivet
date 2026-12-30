import createClient from "openapi-fetch";
import type { components, paths } from "./schema.ts";

type Schemas = components["schemas"];
export type PublicPage = Schemas["PublicPage"];
export type PublicImage = Schemas["PublicImage"];
export type LiveRelease = Schemas["LiveRelease"];
export type PageLookup =
  | Schemas["PageResult"]
  | { kind: "notFound" }
  /** The revision is no longer published: look up which one is active again. */
  | { kind: "gone" };

export type PreviewLookup =
  | { kind: "page"; revision: number; manifestId: string; page: PublicPage }
  | { kind: "notFound" }
  /** The editor's session is missing, or it expired. */
  | { kind: "signedOut" };

/** The backend did not answer or answered something unexpected. It does not mean the page is missing. */
export class BackendError extends Error {
  override name = "BackendError";
}

export interface PreviewOf {
  /** Instead of the draft. */
  release?: number;
  /** Instead of the main one. */
  language?: string;
}

export interface Backend {
  live(): Promise<LiveRelease>;
  page(revision: number, path: string): Promise<PageLookup>;
  /** `cookie` is the editor's, with their session. */
  preview(pageId: string, cookie: string, of?: PreviewOf): Promise<PreviewLookup>;
}

export interface BackendOptions {
  url: string;
  token: string;
  fetch?: (request: Request) => Promise<Response>;
}

/** Client of the internal routes, for the Astro server. It must never reach the browser. */
export function createBackend({ url, token, fetch = globalThis.fetch }: BackendOptions): Backend {
  const client = createClient<paths>({
    baseUrl: url,
    headers: { authorization: `Bearer ${token}` },
    fetch,
  });
  const signal = () => AbortSignal.timeout(5000);

  async function attempt<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (cause) {
      throw new BackendError("the backend does not respond", { cause });
    }
  }

  return {
    async live() {
      const { data, error, response } = await attempt(() => client.GET("/internal/v1/live", { signal: signal() }));
      if (data) return data;
      throw new BackendError(`live: ${response.status} ${error?.message ?? ""}`);
    },
    async page(revision, path) {
      const { data, error, response } = await attempt(() =>
        client.GET("/internal/v1/releases/{revision}/page", {
          params: { path: { revision }, query: { path } },
          signal: signal(),
        }),
      );
      if (data) return data;
      // Only the contract code counts: a 404 from a proxy does not take the page down.
      if (error?.code === "page_not_found") return { kind: "notFound" };
      if (error?.code === "gone") return { kind: "gone" };
      throw new BackendError(`page: ${response.status} ${error?.message ?? ""}`);
    },
    async preview(pageId, cookie, of) {
      const { data, error, response } = await attempt(() =>
        client.GET("/internal/v1/preview/{pageId}", {
          params: { path: { pageId }, query: { ...of } },
          headers: { cookie },
          signal: signal(),
        }),
      );
      if (data) return { kind: "page", ...data };
      if (error?.code === "page_not_found") return { kind: "notFound" };
      if (error?.code === "unauthenticated") return { kind: "signedOut" };
      throw new BackendError(`preview: ${response.status} ${error?.message ?? ""}`);
    },
  };
}
