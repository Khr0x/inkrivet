import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Backend, PreviewLookup, PublicPage } from "@inkrivet/client";
import {
  anchor,
  defineBlock,
  defineSite,
  integer,
  list,
  media,
  questions,
  select,
  text,
  toManifest,
} from "@inkrivet/sdk";
import { resolvePreview } from "../src/preview.ts";
import { type Registry, previewContext, publicContext } from "../src/registry.ts";

const card = defineBlock({
  type: "card",
  version: 1,
  label: "Card",
  fields: {
    title: text({ label: "T", max: 9 }),
    anchor: anchor({ label: "A" }),
    photo: media({ label: "F" }),
    tone: select({ label: "C", options: { warm: "Warm", cold: "Cold" } }),
    items: list({ label: "L", max: 3, of: { price: integer({ label: "P", min: -5, max: 9 }) } }),
    asks: questions({ label: "Q", max: 3, start: [{ kind: "name", label: "Name" }] }),
  },
});
const site = defineSite({ id: "x", themes: ["x"], layouts: ["default"], blocks: [card] });
const registry = { site, blocks: { card: null }, layouts: { default: null } } as unknown as Registry;
const { manifestId } = toManifest(site);

const page = (props: Record<string, unknown> = {}, change: Partial<PublicPage> = {}): PublicPage => ({
  kind: "page",
  language: "en",
  languages: [],
  home: "/",
  theme: "x",
  style: {},
  name: "",
  footer: "",
  navigation: [],
  path: "/",
  layout: "default",
  seo: { title: "", description: "", index: true },
  blocks: [{ id: "blk_a", type: "card", version: 1, props }],
  media: {},
  ...change,
});

async function visit(cookie: string | undefined, reply?: PreviewLookup | Error, query = "") {
  const asked: unknown[][] = [];
  const preview: Backend["preview"] = async (...args) => {
    asked.push(args);
    if (!reply || reply instanceof Error) throw reply ?? new Error("unexpected query");
    return reply;
  };
  const request = new Request(`https://x.example/_cms/preview/pg_a${query}`, cookie ? { headers: { cookie } } : {});
  const headers = new Headers();
  const log = mock.method(console, "error", () => {});
  const result = await resolvePreview({ request, response: { headers } }, registry, "pg_a", { preview } as Backend);
  log.mock.restore();
  const response = result.kind === "response" ? result.response : undefined;
  return {
    asked,
    result,
    status: response?.status,
    headers: response?.headers ?? headers,
    html: await response?.text(),
  };
}
const SESSION = "__Host-inkrivet=abc";
const found = (model = page()): PreviewLookup => ({ kind: "page", revision: 2, manifestId, page: model });

test("only the session cookie is forwarded", async () => {
  const { asked, result } = await visit(`_ga=1; ${SESSION}; cart=9`, found());
  assert.deepEqual(asked, [["pg_a", SESSION, { release: undefined, language: undefined }]]);
  assert.equal(result.kind, "page");
});

test("it can show a release instead of the draft", async () => {
  const { asked } = await visit(SESSION, found(), "?release=12");
  assert.deepEqual(asked, [["pg_a", SESSION, { release: 12, language: undefined }]]);
  const spanish = await visit(SESSION, found(), "?language=es");
  assert.deepEqual(spanish.asked, [["pg_a", SESSION, { release: undefined, language: "es" }]]);
});

test("without a session it does not query, and tells it apart from a missing page", async () => {
  for (const cookie of [undefined, "_ga=1", "x__Host-inkrivet=abc"]) {
    const { asked, status, html } = await visit(cookie);
    assert.deepEqual([asked.length, status], [0, 401], cookie);
    assert.match(html!, /data-cms-preview="signedOut"/);
  }
  assert.equal((await visit(SESSION, { kind: "signedOut" })).status, 401);
  assert.equal((await visit(SESSION, { kind: "notFound" })).status, 404);
});

test("it is never stored or indexed, not even when it fails", async () => {
  const replies = [found(), new Error("down"), { ...found(), manifestId: "other" } as PreviewLookup];
  for (const [i, reply] of replies.entries()) {
    const { headers, status } = await visit(SESSION, reply);
    assert.equal(status, i ? 503 : undefined);
    assert.equal(headers.get("cache-control"), "private, no-store");
    assert.equal(headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match(headers.get("content-security-policy")!, /script-src 'none'.*frame-ancestors 'self'/);
  }
});

test("a half-done draft reaches the components complete", async () => {
  const { result } = await visit(SESSION, found(page({ title: "Hello", items: [{}, { price: 7 }] })));
  assert.ok(result.kind === "page");
  assert.deepEqual(result.model.blocks[0]!.props, {
    title: "Hello",
    anchor: "",
    photo: "",
    tone: "warm",
    items: [{ price: 0 }, { price: 7 }],
    asks: [],
  });
  assert.match(previewContext(result.model, "blk_a").media("").url, /^data:image\/svg/);
});

test("the selection marks do not show up on the public site", () => {
  const ctx = previewContext(page(), "blk_a");
  assert.deepEqual(
    [ctx.blockAttrs(), ctx.fieldAttrs("title")],
    [{ "data-cms-block": "blk_a" }, { "data-cms-field": "title" }],
  );
  const open = publicContext(page(), "blk_x");
  assert.deepEqual([open.blockAttrs(), open.fieldAttrs("title")], [{}, {}]);
});
