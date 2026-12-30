import createClient from "openapi-fetch";
import type { components, paths } from "./schema.ts";

type Schemas = components["schemas"];
export type Asset = Schemas["Asset"];
export type AssetList = Schemas["AssetList"];
export type Document = Schemas["Document"];
export type DraftReview = Schemas["DraftReview"];
export type Issue = Schemas["Issue"];
export type Manifest = Schemas["Manifest"];
export type Release = Schemas["ReleaseInfo"];
export type ReleaseList = Schemas["ReleaseList"];
/** A section kept to use it again. */
export type SavedSection = Schemas["SectionInfo"];
export type Submission = Schemas["SubmissionInfo"];
export type SubmissionList = Schemas["SubmissionList"];
export type PublishResponse = Schemas["PublishResponse"];
export type SessionInfo = Schemas["SessionInfo"];
export type Draft = { revision: number; document: Document };

/** `network`: there was no answer, so it is unknown whether the operation completed. */
export type StudioErrorCode = Schemas["ErrorBody"]["code"] | "network";

export class StudioError extends Error {
  override name = "StudioError";
  code: StudioErrorCode;
  issues: Issue[];

  constructor(code: StudioErrorCode, message: string, issues: Issue[] = []) {
    super(message);
    this.code = code;
    this.issues = issues;
  }
}

export type Studio = ReturnType<typeof createStudio>;

/** Panel client. The session travels in a cookie JavaScript cannot read. */
export function createStudio(options: { url?: string; fetch?: typeof globalThis.fetch } = {}) {
  const client = createClient<paths>({
    baseUrl: options.url ?? "",
    fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
  });
  let csrf = "";

  type Reply<T> = { data?: T; error?: unknown; response: Response };

  async function send<T>(call: () => Promise<Reply<T>>): Promise<Reply<T>> {
    let reply: Reply<T>;
    try {
      reply = await call();
    } catch {
      throw new StudioError("network", "there is no connection to the server");
    }
    if (reply.response.ok) return reply;
    const { code, message, issues } = (reply.error ?? {}) as Partial<Schemas["ErrorBody"]>;
    // A proxy may answer on its own, without the contract format.
    if (!code && reply.response.status === 413) {
      throw new StudioError("too_large", "the server does not accept files this large; tell whoever manages it");
    }
    if (!code) throw new StudioError("unavailable", `the server answered ${reply.response.status}`);
    throw new StudioError(code, message ?? code, issues);
  }

  const read = async <T>(call: () => Promise<Reply<T>>) => (await send(call)).data as T;

  async function open(call: () => Promise<Reply<SessionInfo>>) {
    const session = await read(call);
    csrf = session.csrfToken;
    return session;
  }

  const session = () => open(() => client.GET("/_cms/api/v1/session"));

  /** After signing in again in another tab, the cookie is a different one: retried once. */
  async function mutate<T>(call: () => Promise<Reply<T>>) {
    const used = csrf;
    try {
      return await send(call);
    } catch (error) {
      if (!(error instanceof StudioError) || error.code !== "forbidden") throw error;
      await session();
      if (csrf === used) throw error;
      return await send(call);
    }
  }
  const headers = () => ({ "x-csrf-token": csrf });
  const signal = () => AbortSignal.timeout(20_000);

  return {
    session,
    login: (body: Schemas["LoginRequest"]) => open(() => client.POST("/_cms/api/v1/auth/login", { body })),
    invitation: (token: string) => read(() => client.POST("/_cms/api/v1/auth/invitation", { body: { token } })),
    setPassword: (body: Schemas["PasswordRequest"]) => open(() => client.POST("/_cms/api/v1/auth/password", { body })),
    logout: async () => {
      await mutate(() => client.POST("/_cms/api/v1/auth/logout", { headers: headers() }));
    },
    manifest: () => read(() => client.GET("/_cms/api/v1/manifest")),
    /** One part of the library, newest image first. */
    assets: (before?: string): Promise<AssetList> =>
      read(() => client.GET("/_cms/api/v1/assets", { params: { query: { before } }, signal: signal() })),
    /** One specific image, even if it can no longer be picked. */
    asset: (id: string): Promise<Asset> =>
      read(() => client.GET("/_cms/api/v1/assets/{id}", { params: { path: { id } }, signal: signal() })),
    /** Adds an image to the library. It may be slow on a bad connection: it can be cancelled. */
    async uploadAsset(file: File, cancel: AbortSignal): Promise<Asset> {
      const form = new FormData();
      form.set("file", file);
      const { data } = await mutate(() =>
        client.POST("/_cms/api/v1/assets", {
          headers: headers(),
          // The schema describes the file as binary text; the form is sent as is.
          body: form as unknown as { file: string },
          signal: AbortSignal.any([cancel, AbortSignal.timeout(180_000)]),
        }),
      );
      return data!;
    },
    async draft(): Promise<Draft> {
      const { data, response } = await send(() => client.GET("/_cms/api/v1/draft", { signal: signal() }));
      // A compressing proxy may prepend `W/`.
      const revision = Number(response.headers.get("etag")?.match(/"draft-(\d+)"/)?.[1]);
      if (!revision) throw new StudioError("unavailable", "the draft arrived without its revision");
      return { revision, document: data as Document };
    },
    /** Returns the new revision. Fails with `stale_revision` if someone saved before. */
    async saveDraft(revision: number, body: Document): Promise<number> {
      const { data } = await mutate(() =>
        client.PUT("/_cms/api/v1/draft", {
          params: { header: { "If-Match": `"draft-${revision}"` } },
          headers: headers(),
          body,
          signal: signal(),
        }),
      );
      return data!.revision;
    },
    /** The releases, newest first. The first one is the active one. */
    releases: (before?: number): Promise<ReleaseList> =>
      read(() => client.GET("/_cms/api/v1/releases", { params: { query: { before } }, signal: signal() })),
    release: (revision: number): Promise<Document> =>
      read(() => client.GET("/_cms/api/v1/releases/{revision}", { params: { path: { revision } }, signal: signal() })),
    /**
     * Copies that release into the draft and returns its new revision. Does not change the
     * site. Fails with `conflict` if the draft is no longer at `expectedDraftRevision`.
     */
    async restore(release: number, expectedDraftRevision: number): Promise<number> {
      const { data } = await mutate(() =>
        client.POST("/_cms/api/v1/releases/{revision}/restore", {
          params: { path: { revision: release } },
          headers: headers(),
          body: { expectedDraftRevision },
          signal: signal(),
        }),
      );
      return data!.revision;
    },
    /** The sections kept to use them again, newest first. */
    sections: async (): Promise<SavedSection[]> =>
      (await read(() => client.GET("/_cms/api/v1/sections", { signal: signal() }))).sections,
    /** Keeps a copy of a section. */
    async saveSection(name: string, block: SavedSection["block"]): Promise<SavedSection> {
      const { data } = await mutate(() =>
        client.POST("/_cms/api/v1/sections", { headers: headers(), body: { name, block }, signal: signal() }),
      );
      return data!;
    },
    async renameSection(id: number, name: string): Promise<void> {
      await mutate(() =>
        client.PATCH("/_cms/api/v1/sections/{id}", {
          params: { path: { id } },
          headers: headers(),
          body: { name },
          signal: signal(),
        }),
      );
    },
    /** Deletes it forever. Its copies on the pages stay. */
    async deleteSection(id: number): Promise<void> {
      await mutate(() =>
        client.DELETE("/_cms/api/v1/sections/{id}", {
          params: { path: { id } },
          headers: headers(),
          signal: signal(),
        }),
      );
    },
    /** What visitors sent, newest first. */
    submissions: (before?: number): Promise<SubmissionList> =>
      read(() => client.GET("/_cms/api/v1/submissions", { params: { query: { before } }, signal: signal() })),
    /** How many messages are unread, without fetching any. */
    unread: async (): Promise<number> =>
      (await read(() => client.GET("/_cms/api/v1/submissions/unread", { signal: signal() }))).unread,
    async markSubmission(id: number, isRead: boolean): Promise<void> {
      await mutate(() =>
        client.PATCH("/_cms/api/v1/submissions/{id}", {
          params: { path: { id } },
          headers: headers(),
          body: { read: isRead },
          signal: signal(),
        }),
      );
    },
    /** Deletes it forever. */
    async deleteSubmission(id: number): Promise<void> {
      await mutate(() =>
        client.DELETE("/_cms/api/v1/submissions/{id}", {
          params: { path: { id } },
          headers: headers(),
          signal: signal(),
        }),
      );
    },
    /** How many messages that retention period would already delete. Changes nothing. */
    previewRetention: async (days: number): Promise<number> =>
      (
        await read(() =>
          client.GET("/_cms/api/v1/submissions/retention", { params: { query: { days } }, signal: signal() }),
        )
      ).deleted,
    /** Sets the period and deletes whatever is already past it. With `null` nothing is deleted. */
    async setRetention(days: number | null): Promise<number> {
      const { data } = await mutate(() =>
        client.PUT("/_cms/api/v1/submissions/retention", { headers: headers(), body: { days }, signal: signal() }),
      );
      return data!.deleted;
    },
    /** What would happen when publishing the saved draft. */
    async review(): Promise<DraftReview> {
      const call = () => client.POST("/_cms/api/v1/draft/validate", { headers: headers(), signal: signal() });
      return (await mutate(call)).data!;
    },
    /**
     * Publishes that exact revision. If the answer is lost it can be repeated: it does not
     * create another one. Fails with `conflict` if the draft moved on.
     */
    async publish(expectedRevision: number): Promise<PublishResponse> {
      const { data } = await mutate(() =>
        client.POST("/_cms/api/v1/releases", { headers: headers(), body: { expectedRevision }, signal: signal() }),
      );
      return data!;
    },
  };
}
