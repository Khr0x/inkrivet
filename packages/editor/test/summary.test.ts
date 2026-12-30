import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Document } from "@inkrivet/client/studio";
import { hasChanges, summarize } from "../src/index.ts";

const seed = JSON.parse(
  await readFile(new URL("../../../contracts/fixtures/loma-cafe.document.json", import.meta.url), "utf8"),
) as Document;

function after(change: (document: Document) => void) {
  const next = structuredClone(seed);
  change(next);
  return summarize(seed, next);
}

test("without differences there is nothing to show", () => {
  assert.deepEqual(
    after(() => {}),
    { pages: [], site: [] },
  );
});

test("the first release includes every page", () => {
  const { pages, site } = summarize(null, seed);
  assert.deepEqual(
    pages.map(({ kind, page }) => [kind, page.id]),
    [["added", "pg_home"]],
  );
  assert.deepEqual(site, []);
});

test("a field shows its previous value and the new one", () => {
  const { pages } = after((d) => {
    d.pages[0]!.blocks[0]!.props.title = "Other";
  });
  const [change] = pages[0]!.blocks;
  assert.equal(change!.block.id, "blk_intro");
  assert.deepEqual(change!.fields, [{ field: "title", before: seed.pages[0]!.blocks[0]!.props.title, after: "Other" }]);
  assert.equal("visible" in change!, false);
});

test("no change is left out of the summary", () => {
  const page = (d: Document) => d.pages[0]!;
  const changes: Record<string, (d: Document) => void> = {
    "field removed": (d) => delete page(d).blocks[0]!.props.title,
    "section hidden": (d) => (page(d).blocks[0]!.visible = !page(d).blocks[0]!.visible),
    "section version": (d) => page(d).blocks[0]!.version++,
    "new section": (d) => page(d).blocks.push({ ...page(d).blocks[0]!, id: "blk_new" }),
    "section removed": (d) => page(d).blocks.pop(),
    order: (d) => page(d).blocks.reverse(),
    ruta: (d) => (page(d).path = "/x"),
    layout: (d) => (page(d).layout = "x"),
    "search engine title": (d) => (page(d).seo.title = "x"),
    indexing: (d) => (page(d).seo.index = !page(d).seo.index),
    "new page": (d) => d.pages.push({ ...page(d), id: "pg_x", path: "/x" }),
    "page removed": (d) => d.pages.pop(),
    tema: (d) => (d.theme = "x"),
    style: (d) => (d.style = { palette: "x" }),
    name: (d) => (d.globals.name = "x"),
    pie: (d) => (d.globals.footer = "x"),
    menu: (d) => d.globals.navigation.pop(),
    redirect: (d) => d.redirects.push({ from: "/old", pageId: "pg_home" }),
  };
  for (const [name, change] of Object.entries(changes)) {
    const { pages, site } = after(change);
    assert.equal(pages.length + site.length, 1, name);
  }
});

test("a draft is nothing to publish", () => {
  const page = { ...structuredClone(seed.pages[0]!), id: "pg_x", path: "/x", hidden: true };
  assert.equal(hasChanges(seed, structuredClone(seed)), false);
  // Nor is its link, which does not show either.
  const navigation = [...seed.globals.navigation, { pageId: "pg_x", label: "X" }];
  const globals = { ...seed.globals, navigation };
  assert.equal(hasChanges(seed, { ...seed, globals, pages: [...seed.pages, page] }), false);
  assert.equal(hasChanges(seed, { ...seed, pages: [...seed.pages, { ...page, hidden: undefined }] }), true);
  assert.equal(hasChanges(null, seed), true);
});
