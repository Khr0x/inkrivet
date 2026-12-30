import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import site from "../../../apps/playground/src/cms/site.ts";
import {
  areaOf,
  type Fields,
  blockSchema,
  date,
  defineBlock,
  defineCollection,
  defineSite,
  entries,
  formatDate,
  link,
  questions,
  style,
  text,
  playerOf,
  startAt,
  startOf,
  toManifest,
  toVideo,
} from "../src/index.ts";

const contracts = new URL("../../../contracts/", import.meta.url);
const json = async (path: string) => JSON.parse(await readFile(new URL(path, contracts), "utf8"));

/** Rust checks these same cases with the generated manifest. */
test("decides the same as Rust", async () => {
  const seed = await json("fixtures/loma-cafe.document.json");
  const { cases, blocks } = await json("fixtures/block-cases.json");
  for (const { block, field, value, repeat, remove, valid } of cases) {
    const definition = site.blocks.find(({ type }) => type === block)!;
    const props = blocks[block] ?? seed.pages[0].blocks.find(({ type }: { type: string }) => type === block).props;
    const changed = { ...props, [field]: repeat ? repeat[0].repeat(repeat[1]) : value };
    if (remove) delete changed[field];
    const result = blockSchema(
      definition,
      seed.languages.slice(1).map(({ code }: { code: string }) => code),
    ).safeParse(changed);
    assert.equal(result.success, valid, `${block}.${field} = ${JSON.stringify(value ?? repeat)}`);
  }
});

const post = defineBlock({
  type: "post",
  version: 1,
  label: "Post",
  fields: { title: text({ label: "Title", max: 80, required: true }), day: date({ label: "Date" }) },
});
const blog = defineCollection({
  name: "blog",
  label: "Blog",
  item: "Post",
  path: "/blog",
  block: post,
  title: "title",
  date: "day",
});
const listing = defineBlock({
  type: "posts",
  version: 1,
  label: "Posts",
  fields: { posts: entries({ label: "How many", of: blog }) },
});
const withBlog = (changes: object = {}) =>
  defineSite({
    id: "x",
    themes: ["a"],
    layouts: ["default"],
    blocks: [post, listing],
    collections: [blog],
    ...changes,
  });

test("dates and limits are the same as in Rust", async () => {
  const { dates, limits } = await json("fixtures/block-cases.json");
  for (const { value, valid } of dates)
    assert.equal(blockSchema(post).safeParse({ title: "x", day: value }).success, valid, JSON.stringify(value));
  for (const { value, valid } of limits)
    assert.equal(blockSchema(listing).safeParse({ posts: value }).success, valid, JSON.stringify(value));
  assert.ok(blockSchema(listing).safeParse({}).success, "all of them");
});

test("a collection names its block and its fields in the manifest", () => {
  const { collections, blocks } = toManifest(withBlog());
  assert.deepEqual(collections, [
    { name: "blog", label: "Blog", item: "Post", path: "/blog", block: "post", title: "title", date: "day" },
  ]);
  assert.deepEqual(blocks[1]!.fields, {
    posts: { label: "How many", required: false, rule: { kind: "entries", collection: "blog" } },
  });
  // What sites already have stays the same.
  assert.ok(!("collections" in toManifest(site)));
});

test("a collection that could not work is rejected", () => {
  const wrong = (changes: object) => () => withBlog({ collections: [{ ...blog, ...changes }] });
  assert.throws(wrong({ path: "/" }), /cannot be at \//);
  assert.throws(wrong({ name: "My blog" }), /lowercase letters/);
  assert.throws(wrong({ title: "day" }), /required text as its title/);
  assert.throws(wrong({ date: "title" }), /needs a date/);
  assert.throws(wrong({ start: { block: post, pieces: ["text"] } }), /starts with a piece text/);
  assert.throws(() => withBlog({ blocks: [listing] }), /the block post, which the site does not have/);
  assert.throws(() => withBlog({ collections: [] }), /no collection blog/);
  assert.throws(() => withBlog({ collections: [blog, blog] }), /is repeated/);
  assert.throws(() => withBlog({ collections: [blog, { ...blog, name: "news" }] }), /more than one collection/);
});

test("a date is read the same day everywhere", () => {
  assert.equal(formatDate("2026-03-31", "en"), "March 31, 2026");
  assert.equal(formatDate("2026-03-31", "es"), "31 de marzo de 2026");
  assert.equal(formatDate("", "en"), "");
});

test("the manifest changes its identifier with any rule", () => {
  const make = (max: number) =>
    toManifest(
      defineSite({
        id: "x",
        themes: ["a"],
        layouts: ["default"],
        blocks: [defineBlock({ type: "t", version: 1, label: "T", fields: { a: text({ label: "A", max }) } })],
      }),
    );
  assert.equal(make(1).manifestId, make(1).manifestId);
  assert.notEqual(make(1).manifestId, make(2).manifestId);
  assert.match(make(1).manifestId, /^x-[0-9a-f]{12}$/);
});

test("rejects repeated blocks", () => {
  const block = defineBlock({ type: "t", version: 1, label: "T", fields: { a: link({ label: "A" }) } });
  assert.throws(() => defineSite({ id: "x", themes: [], layouts: [], blocks: [block, block] }), /is repeated/);
});

test("a block is one form at most", () => {
  const form = questions({ label: "Questions", max: 5, start: [{ kind: "email", label: "Email" }] });
  assert.deepEqual(form.rule.kind === "questions" && form.rule.start, [
    { kind: "email", label: "Email", required: false, options: [] },
  ]);
  const block = defineBlock({ type: "t", version: 1, label: "T", fields: { a: form, b: form } });
  assert.throws(() => defineSite({ id: "x", themes: [], layouts: [], blocks: [block] }), /more than one form/);
});

test("the site only declares style fields for how it looks", () => {
  const make = (style: Fields) => defineSite({ id: "x", themes: ["a"], style, layouts: [], blocks: [] });
  const palette = style({ label: "Colors", options: { blue: { label: "Blue", colors: ["#00f"] }, red: "Red" } });
  const { style: exported } = toManifest(make({ palette })) as unknown as { style: Fields };
  assert.deepEqual(exported.palette!.rule, {
    kind: "select",
    options: [
      { value: "blue", label: "Blue", colors: ["#00f"] },
      { value: "red", label: "Red" },
    ],
    style: true,
  });
  assert.throws(() => make({ title: text({ label: "Title", max: 9 }) }), /is not a style field/);
  // It would write over what the panel uses.
  assert.throws(() => make({ "cms-preview": palette }), /only have letters/);
  assert.throws(() => make({ cmsPreview: palette }), /only have letters/);
  assert.deepEqual(areaOf("headerMenuSize"), { area: "header", name: "menuSize" });
  assert.deepEqual(areaOf("headers"), { name: "headers" });
  assert.equal("style" in toManifest(defineSite({ id: "x", themes: ["a"], layouts: [], blocks: [] })), false);
});

test("any address of a video becomes the same one", () => {
  const youTube = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  for (const pasted of [
    youTube,
    " https://youtu.be/dQw4w9WgXcQ?si=abc&t=soon ",
    "youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&t=0s",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  ]) {
    assert.equal(toVideo(pasted), youTube, pasted);
  }
  assert.equal(toVideo("vimeo.com/channels/staffpicks/76979871"), "https://vimeo.com/76979871");
  assert.equal(toVideo("https://vimeo.com/76979871/8272103f6e?share=copy"), "https://vimeo.com/76979871/8272103f6e");
  assert.equal(
    toVideo("https://player.vimeo.com/video/76979871?h=8272103f6e"),
    "https://vimeo.com/76979871/8272103f6e",
  );
  for (const other of [
    "",
    "a video",
    "https://www.youtube.com/@channel",
    "https://www.youtube.com/watch?v=short",
    "https://vimeo.com/about",
    "https://youtube.com.example/watch?v=dQw4w9WgXcQ",
    "https://example.com/?u=https://youtu.be/dQw4w9WgXcQ",
    "javascript:alert(1)//youtu.be/dQw4w9WgXcQ",
  ]) {
    assert.equal(toVideo(other), undefined, other);
  }

  assert.equal(playerOf(youTube), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0");
  assert.equal(
    playerOf("https://vimeo.com/76979871/8272103f6e"),
    "https://player.vimeo.com/video/76979871?h=8272103f6e&autoplay=1&dnt=1",
  );
  assert.equal(playerOf("https://example.com/"), undefined);
});

test("a video keeps the second it starts at", () => {
  const [youTube, vimeo] = ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://vimeo.com/76979871"];
  for (const [pasted, stored] of [
    ["https://youtu.be/dQw4w9WgXcQ?si=abc&t=90", `${youTube}&t=90`],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s", `${youTube}&t=90`],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ?start=3725", `${youTube}&t=3725`],
    [`${youTube}&t=999999`, youTube],
    ["https://vimeo.com/76979871#t=1h2m5s", `${vimeo}#t=3725s`],
    [`${vimeo}/8272103f6e#t=90s`, `${vimeo}/8272103f6e#t=90s`],
  ] as const) {
    assert.equal(toVideo(pasted), stored, pasted);
    assert.equal(toVideo(stored), stored);
  }
  assert.deepEqual([startOf(youTube), startOf(`${youTube}&t=90`), startOf(`${vimeo}#t=90s`)], [0, 90, 90]);
  assert.equal(startAt(`${youTube}&t=90`, 5), `${youTube}&t=5`);
  assert.equal(startAt(`${vimeo}#t=90s`, 0), vimeo);

  const player = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=90";
  assert.equal(playerOf(`${youTube}&t=90`), player);
  assert.equal(playerOf(`${youTube}&t=90`, { loop: true }), `${player}&mute=1&loop=1&playlist=dQw4w9WgXcQ`);
  assert.equal(
    playerOf(`${vimeo}#t=90s`, { loop: true }),
    "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&muted=1&loop=1#t=90s",
  );
});
