import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Backend, PageLookup, PublicPage } from "@inkrivet/client";
import { date, defineBlock, defineCollection, defineSite, entries, style, text, toManifest } from "@inkrivet/sdk";
import { type Registry, publicContext, styleAttrs } from "../src/registry.ts";
import { complete, resolvePublicPage, siteAround } from "../src/resolve.ts";

const note = defineBlock({
  type: "note",
  version: 2,
  label: "Note",
  fields: { a: text({ label: "A", max: 9 }), tone: style({ label: "T", options: { warm: "W", cold: "C" } }) },
});
const site = defineSite({ id: "x", themes: ["x"], layouts: ["default"], blocks: [note] });
const registry = { site, blocks: { note: null }, layouts: { default: null } } as unknown as Registry;
const { manifestId } = toManifest(site);

const page = (change: Partial<PublicPage> = {}): PublicPage => ({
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
  blocks: [{ id: "blk_a", type: "note", version: 2, props: { a: "x", tone: "cold" } }],
  media: {},
  ...change,
});

async function visit(url: string, ...replies: (PageLookup | Error)[]) {
  const asked: [number, string][] = [];
  const backend: Backend = {
    live: async () => ({ activeRevision: 10 + asked.length, manifestId }),
    preview: async () => ({ kind: "signedOut" }),
    page: async (...args) => {
      asked.push(args);
      const reply = replies.shift();
      if (!reply || reply instanceof Error) throw reply ?? new Error("unexpected query");
      return reply;
    },
  };
  return { asked, ...(await open(url, backend)) };
}

async function open(url: string, backend: Backend) {
  const headers = new Headers();
  const log = mock.method(console, "error", () => {});
  const result = await resolvePublicPage({ url: new URL(url), response: { headers } }, registry, backend);
  log.mock.restore();
  const response = result.kind === "response" ? result.response : undefined;
  return { result, headers, status: response?.status, location: response?.headers.get("location"), log };
}

test("composes the page of the active revision", async () => {
  const { result, asked, headers } = await visit("https://x.example/a/b?utm=1", page());
  assert.deepEqual(result, { kind: "page", model: page() });
  assert.deepEqual(asked, [[10, "/a/b"]]);
  assert.equal(headers.get("cache-control"), "private, no-cache");
});

test("what was published before a style option existed gets the first one", async () => {
  const old = page({ blocks: [{ id: "blk_a", type: "note", version: 2, props: { a: "x" } }] });
  const { result } = await visit("https://x.example/", old);
  assert.deepEqual(result.kind === "page" && result.model.blocks[0]!.props, { a: "x", tone: "warm" });
});

test("a listing receives its entries complete", async () => {
  const post = defineBlock({
    type: "post",
    version: 1,
    label: "Post",
    fields: { title: text({ label: "Title", max: 9, required: true }), day: date({ label: "Date" }) },
  });
  const blog = defineCollection({
    name: "blog",
    label: "Blog",
    item: "Post",
    path: "/blog",
    block: post,
    title: "title",
  });
  const list = defineBlock({
    type: "list",
    version: 1,
    label: "List",
    fields: { posts: entries({ label: "How many", of: blog }) },
  });
  const withBlog = defineSite({ ...site, blocks: [note, post, list], collections: [blog] });
  const shown = (props: Record<string, unknown>) =>
    complete(page({ blocks: [{ id: "blk_l", type: "list", version: 1, props }] }), withBlog).blocks[0]!.props;
  assert.deepEqual(shown({ posts: [{ href: "/blog/a", props: { title: "A" } }] }), {
    posts: [{ href: "/blog/a", props: { title: "A", day: "" } }],
  });
  assert.deepEqual(shown({}), { posts: [] });
});

test("redirects without leaving the site and keeps the query", async () => {
  const moved = await visit("https://x.example/old?utm=1", { kind: "redirect", location: "/new" });
  assert.deepEqual([moved.status, moved.location], [301, "/new?utm=1"]);
  const slash = await visit("https://x.example/tastings/?utm=1");
  assert.deepEqual([slash.status, slash.location, slash.asked.length], [301, "/tastings?utm=1", 0]);
  for (const path of ["//other.example/", "//", "/../..//other.example/", "/%2f%2fother.example/"]) {
    const { status, location } = await visit(`https://x.example${path}`, { kind: "notFound" });
    assert.deepEqual([status, location], [404, null], path);
  }
});

test("an impossible path is a 404 without querying the backend", async () => {
  for (const path of ["/favicon.ico", "/Tastings", "/a%20b", "/wp-login.php", "/_cms/x"]) {
    const { status, asked } = await visit(`https://x.example${path}`);
    assert.deepEqual([status, asked.length], [404, 0], path);
  }
  assert.equal((await visit("https://x.example/other", { kind: "notFound" })).status, 404);
});

test("if the revision is dropped halfway, it starts again only once", async () => {
  const retried = await visit("https://x.example/", { kind: "gone" }, page());
  assert.equal(retried.result.kind, "page");
  assert.deepEqual(retried.asked, [
    [10, "/"],
    [11, "/"],
  ]);
  assert.equal((await visit("https://x.example/", { kind: "gone" }, { kind: "gone" })).status, 503);
});

test("a failure is a 503, never a 404, and is logged", async () => {
  const failures = [
    new Error("down"),
    page({ layout: "other" }),
    page({ layout: "constructor" }),
    page({ blocks: [{ id: "blk_a", type: "note", version: 1, props: {} }] }),
    page({ blocks: [{ id: "blk_a", type: "video", version: 1, props: {} }] }),
  ];
  for (const failure of failures) {
    const { status, log, result } = await visit("https://x.example/", failure);
    assert.equal(status, 503);
    assert.equal(log.mock.callCount(), 1);
    assert.ok(result.kind === "response" && result.response.headers.get("cache-control") === "no-store");
  }
  const other: Backend = {
    live: async () => ({ activeRevision: 1, manifestId: "x-other" }),
    page: async () => page(),
    preview: async () => ({ kind: "signedOut" }),
  };
  assert.equal((await open("https://x.example/", other)).status, 503, "different manifests");
});

test("a missing image is detected when composing", () => {
  assert.throws(() => publicContext(page(), "blk_x").media("img_x"), /img_x/);
});

test("the site looks as was chosen, and as its first options in the rest", async () => {
  const options = { warm: "Warm", cold: "Cold" };
  const styled = defineSite({
    ...site,
    style: { tone: style({ label: "T", options }), ink: style({ label: "I", options }) },
  });
  const live = { activeRevision: 3, manifestId: toManifest(styled).manifestId };
  const backend = (reply: () => PageLookup): Backend => ({
    live: async () => live,
    preview: async () => ({ kind: "signedOut" }),
    page: async () => reply(),
  });
  const home = backend(() => page({ style: { tone: "cold" } }));
  const url = new URL("https://x.example/");
  const result = await resolvePublicPage(
    { url, response: { headers: new Headers() } },
    { ...registry, site: styled },
    home,
  );
  assert.deepEqual(result.kind === "page" && result.model.style, { tone: "cold", ink: "warm" });
  assert.deepEqual(styleAttrs({ tone: "cold", ink: "warm" }), { "data-tone": "cold", "data-ink": "warm" });
  // Those of the header go on it, and not on the whole page.
  const mixed = { tone: "cold", headerMenuSize: "big" };
  assert.deepEqual(styleAttrs(mixed), { "data-tone": "cold" });
  assert.deepEqual(styleAttrs(mixed, "header"), { "data-menu-size": "big" });

  // For the pages that do not come from the CMS.
  const around = { style: { tone: "cold", ink: "warm" }, language: "en", home: "/" };
  assert.deepEqual(await siteAround(styled, "/nothing", home), around);
  const log = mock.method(console, "error", () => {});
  const failed = backend(() => {
    throw new Error("no answer");
  });
  const first = { ...around, style: { tone: "warm", ink: "warm" } };
  assert.deepEqual(await siteAround(styled, "/nothing", failed), first);
  log.mock.restore();
});

test("what does not come from the CMS is in the language of its address", async () => {
  const asked: string[] = [];
  const backend = (known: string[]): Backend => ({
    live: async () => ({ activeRevision: 3, manifestId: toManifest(site).manifestId }),
    preview: async () => ({ kind: "signedOut" }),
    async page(_, path) {
      asked.push(path);
      const language = path === "/" ? "en" : "es";
      return known.includes(path) ? page({ language, home: path }) : { kind: "notFound" };
    },
  });
  const spanish = await siteAround(site, "/es/nothing", backend(["/", "/es"]));
  assert.deepEqual([spanish.language, spanish.home], ["es", "/es"]);
  // Visitors cannot see it yet.
  const hidden = await siteAround(site, "/es/nothing", backend(["/"]));
  assert.deepEqual([hidden.language, hidden.home], ["en", "/"]);
  assert.deepEqual(asked, ["/es", "/es", "/"]);

  const log = mock.method(console, "error", () => {});
  const failed = { live: () => Promise.reject(new Error("no answer")) } as unknown as Backend;
  const url = new URL("https://x.example/es/pricing");
  const down = await resolvePublicPage(
    { url, response: { headers: new Headers() } },
    { ...registry, site: site },
    failed,
  );
  log.mock.restore();
  const html = down.kind === "response" ? await down.response.text() : "";
  assert.match(html, /lang="es".*Volvemos/s);
});
