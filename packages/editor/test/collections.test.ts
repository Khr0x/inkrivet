import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Document, Manifest } from "@inkrivet/client/studio";
import {
  type Command,
  conflictChanges,
  createEditor,
  entriesOf,
  entryTitle,
  freePath,
  newEntry,
  problem,
  summarize,
} from "../src/index.ts";

const contract = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../contracts/${path}`, import.meta.url), "utf8"));
const loma: Manifest = contract("blocks/loma-cafe.manifest.json");
const seed: Document = contract("fixtures/loma-cafe.document.json");
const never = { draft: () => Promise.reject(new Error()), saveDraft: () => new Promise<number>(() => {}) };

const text = { kind: "text", maxLength: 100, trim: true } as const;
const blog = {
  name: "blog",
  label: "Blog",
  item: "Post",
  path: "/blog",
  block: "post",
  title: "title",
  date: "date",
  start: { block: "columns", pieces: ["text"], props: { width: "narrow" } },
};
const manifest: Manifest = {
  ...loma,
  blocks: [
    ...loma.blocks,
    {
      type: "post",
      version: 1,
      label: "Post",
      fields: {
        title: { label: "Title", required: true, rule: text },
        summary: { label: "Summary", required: false, rule: text },
        date: { label: "Date", required: false, rule: { kind: "date" } },
      },
    },
  ],
  collections: [blog],
};

function after(document: Document, ...commands: Command[]) {
  const editor = createEditor(never, { revision: 1, document });
  for (const command of commands) editor.change({ pageId: "" }, command);
  editor.dispose();
  return editor.store.getState().document;
}
const insert = (page: Document["pages"][number]): Command => ({ op: "page.insert", pageId: page.id, page });
const post = (id: string, date: string) => {
  const page = newEntry(manifest, blog, { path: `/blog/${id}`, title: `About ${id}` });
  const [own, ...below] = page.blocks;
  return { ...page, id: `pg_${id}`, blocks: [{ ...own!, props: { ...own!.props, date } }, ...below] };
};
const ids = (document: Document) => entriesOf(document, blog).map(({ id }) => id);
const show = (id: string, visible = true): Command => ({ op: "page.show", pageId: `pg_${id}`, visible });
const site = after(
  seed,
  insert(post("beans", "2026-01-10")),
  insert(post("roast", "2026-03-31")),
  insert(post("milk", "2026-01-10")),
  show("beans"),
  show("roast"),
);

test("a new entry is hidden, with its name and somewhere to write", () => {
  const page = newEntry(manifest, blog, { path: "/blog/hello", title: "Hello" });
  assert.deepEqual([page.collection, page.hidden, page.path], ["blog", true, "/blog/hello"]);
  assert.deepEqual(page.seo, { title: "", description: "", index: true });
  const [own, body] = page.blocks;
  assert.deepEqual([own!.type, own!.props.title, own!.props.summary], ["post", "Hello", ""]);
  assert.match(String(own!.props.date), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual([body!.type, body!.props.width], ["columns", "narrow"]);
  const [column, ...others] = body!.props.columns as { span: number; pieces: { type: string }[] }[];
  assert.deepEqual([column!.span, column!.pieces.map(({ type }) => type), others], [12, ["text"], []]);
  assert.equal(entryTitle(manifest, page), "Hello");
});

test("a copy of an entry keeps what it says, except its name", () => {
  const source = site.pages.find(({ id }) => id === "pg_beans")!;
  const [own, ...below] = source.blocks;
  const words = { "@es": { title: "Granos", summary: "Resumen" }, "@fr": { title: "Grains" } };
  const spoken = { ...source, blocks: [{ ...own!, props: { ...own!.props, summary: "All", ...words } }, ...below] };
  const copy = newEntry(manifest, blog, { path: "/blog/copy", title: "Copy" }, spoken);
  assert.equal(copy.hidden, true);
  const { title, summary, date, ...rest } = copy.blocks[0]!.props;
  assert.deepEqual([title, summary, rest], ["Copy", "All", { "@es": { summary: "Resumen" } }]);
  assert.notEqual(date, "2026-01-10");
  assert.ok(copy.blocks.every(({ id }) => !source.blocks.some((block) => block.id === id)));
});

test("its address goes inside the one of the collection", () => {
  assert.equal(freePath(site, "Fresh Milk", "/blog"), "/blog/fresh-milk");
  assert.equal(freePath(site, "Milk", "/blog"), "/blog/milk-2");
  assert.equal(freePath(site, "", "/blog"), "");
});

test("the entries are in the order of the site", () => {
  assert.deepEqual(ids(site), ["pg_roast", "pg_milk", "pg_beans"]);
  const { date: _, ...undated } = blog;
  const order = (document: Document) => entriesOf(document, undated).map(({ id }) => id);
  assert.deepEqual(order(site), ["pg_beans", "pg_roast", "pg_milk"]);
  const sorted = after(site, { op: "site.pages", order: ["pg_milk", "pg_beans", "pg_roast"] });
  assert.deepEqual(order(sorted), ["pg_milk", "pg_beans", "pg_roast"]);
  assert.equal(sorted.pages[0]!.id, seed.pages[0]!.id, "the home page stays the first");
});

test("the summary only tells what visitors will see", () => {
  const kinds = (from: Document, to: Document) =>
    summarize(from, to).pages.map(({ kind, page }) => `${kind} ${page.id}`);
  assert.deepEqual(kinds(seed, site), ["added pg_beans", "added pg_roast"]);
  assert.deepEqual(kinds(site, after(site, show("milk"))), ["added pg_milk"]);
  assert.deepEqual(kinds(site, after(site, show("beans", false))), ["removed pg_beans"]);
  assert.deepEqual(kinds(site, after(site, { op: "page.remove", pageId: "pg_milk" })), []);
  const moved = after(site, { op: "site.pages", order: ["pg_roast", "pg_beans"] });
  assert.deepEqual(summarize(site, moved).site, [
    { field: "order", before: ["pg_beans", "pg_roast"], after: ["pg_roast", "pg_beans"] },
  ]);
  assert.deepEqual(summarize(site, site), { pages: [], site: [] });
});

test("showing and sorting entries survive a conflict", () => {
  const order = ["pg_roast", "pg_beans", "pg_milk"];
  const mine = after(site, show("milk"), { op: "site.pages", order });
  const theirs = after(site, { op: "site.set", field: "footer", value: "Theirs" });
  const changes = conflictChanges(site, mine, theirs);
  assert.deepEqual(
    changes.map(({ command, kind }) => `${command.op} ${kind}`),
    ["page.show mine", "site.pages mine"],
  );
  const merged = after(theirs, ...changes.map(({ command }) => command));
  assert.deepEqual(merged.pages, mine.pages);
  assert.equal(merged.globals.footer, "Theirs");
  assert.deepEqual(conflictChanges(site, mine, merged), []);
});

test("a date or a limit that is not one is pointed out", () => {
  const day = { label: "Date", required: false, rule: { kind: "date" } } as const;
  assert.deepEqual([problem(day, ""), problem(day, "2026-02-30")], [undefined, "invalid_type"]);
  assert.equal(problem({ ...day, required: true }, ""), "required");
  const limit = { label: "How many", required: false, rule: { kind: "entries", collection: "blog" } } as const;
  assert.deepEqual(
    [problem(limit, undefined), problem(limit, 3), problem(limit, 0)],
    [undefined, undefined, "out_of_range"],
  );
});
