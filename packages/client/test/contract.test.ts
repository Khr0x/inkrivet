import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import { BackendError, createBackend } from "../src/index.ts";

const contracts = new URL("../../../contracts/", import.meta.url);
const read = (path: string) => readFile(new URL(path, contracts), "utf8");

/** Rust checks these same examples against its DTOs. */
const fixtures: Record<string, string> = {
  "assets.json": "AssetList",
  "draft-review.json": "DraftReview",
  "draft-saved.json": "DraftSaved",
  "error-validation.json": "ErrorBody",
  "invitation-request.json": "InvitationRequest",
  "invitation.json": "Invitation",
  "live.json": "LiveRelease",
  "login-request.json": "LoginRequest",
  "loma-cafe.document.json": "Document",
  "page-redirect.json": "PageResult",
  "page.json": "PageResult",
  "password-request.json": "PasswordRequest",
  "preview.json": "PreviewResult",
  "publish-request.json": "PublishRequest",
  "publish-response.json": "PublishResponse",
  "readiness.json": "Readiness",
  "releases.json": "ReleaseList",
  "restore-request.json": "RestoreRequest",
  "retention-effect.json": "RetentionEffect",
  "retention-update.json": "RetentionUpdate",
  "section-rename.json": "SectionRename",
  "section-request.json": "SectionRequest",
  "sections.json": "SectionList",
  "session.json": "SessionInfo",
  "submission-update.json": "SubmissionUpdate",
  "submissions.json": "SubmissionList",
  "unread-count.json": "UnreadCount",
};

test("every example complies with the OpenAPI schema", async () => {
  const ajv = new Ajv2020({ strict: false, formats: { "date-time": true } });
  ajv.addSchema(parse(await read("openapi.yaml")), "api");
  const files = (await readdir(new URL("fixtures/", contracts))).filter((f) => f !== "block-cases.json");
  assert.deepEqual(files.sort(), Object.keys(fixtures).sort(), "every example is covered");
  for (const [file, name] of Object.entries(fixtures)) {
    const validate = ajv.getSchema(`api#/components/schemas/${name}`);
    assert.ok(validate, name);
    assert.ok(validate(JSON.parse(await read(`fixtures/${file}`))), `${file}: ${ajv.errorsText(validate.errors)}`);
  }
  const manifest = ajv.getSchema("api#/components/schemas/Manifest");
  assert.ok(manifest?.(JSON.parse(await read("blocks/loma-cafe.manifest.json"))), ajv.errorsText(manifest?.errors));
});

function backend(status: number, body: unknown) {
  const requests: Request[] = [];
  const fetch = async (request: Request) => {
    requests.push(request);
    return typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status });
  };
  return { requests, backend: createBackend({ url: "http://cms", token: "secret", fetch }) };
}

test("requests the page of the exact revision with the credential", async () => {
  const redirect = { kind: "redirect", location: "/b" };
  const { requests, backend: cms } = backend(200, redirect);
  assert.deepEqual(await cms.page(13, "/a/b"), redirect);
  assert.equal(requests[0]?.url, "http://cms/internal/v1/releases/13/page?path=%2Fa%2Fb");
  assert.equal(requests[0]?.headers.get("authorization"), "Bearer secret");
});

test("only the backend can say that a page does not exist", async () => {
  const error = (code: string) => ({ code, message: "" });
  assert.deepEqual(await backend(404, error("page_not_found")).backend.page(1, "/"), { kind: "notFound" });
  assert.deepEqual(await backend(410, error("gone")).backend.page(1, "/"), { kind: "gone" });
  for (const [status, body] of [
    [404, error("not_found")],
    [404, "<h1>nginx</h1>"],
    [401, error("unauthenticated")],
    [503, error("unavailable")],
  ] as const) {
    await assert.rejects(backend(status, body).backend.page(1, "/"), BackendError);
    await assert.rejects(backend(status, body).backend.live(), BackendError);
  }
  const down = createBackend({ url: "http://cms", token: "", fetch: () => Promise.reject(new TypeError("x")) });
  await assert.rejects(down.live(), BackendError);
});
