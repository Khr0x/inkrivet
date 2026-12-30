import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Manifest } from "@inkrivet/client/studio";
import { copyBlock, newBlock } from "../src/index.ts";

const manifest: Manifest = JSON.parse(
  readFileSync(new URL("../../../contracts/blocks/loma-cafe.manifest.json", import.meta.url), "utf8"),
);
const [hero, products] = manifest.blocks as [Manifest["blocks"][number], Manifest["blocks"][number]];
const at = (anchor: string) => ({
  ...newBlock(products),
  props: { anchor, title: "Coffees", items: [{ name: "Altura" }] },
});

test("a new section is empty, visible and has its own identity", () => {
  const block = newBlock(hero);
  assert.match(block.id, /^blk_[a-z0-9]{12}$/);
  assert.notEqual(block.id, newBlock(hero).id);
  assert.deepEqual(
    [block.type, block.version, block.visible, block.props.title, block.props.align],
    ["hero", 1, true, "", "left"],
  );
  assert.deepEqual(Object.keys(block.props), Object.keys(hero.fields));
});

test("the copy shares neither identity nor anchor with another section", () => {
  const page = [at("coffees"), at("coffees-2"), at("")];
  const copy = copyBlock(page[0]!, products, page, manifest);
  assert.notEqual(copy.id, page[0]!.id);
  assert.deepEqual(copy.props, { ...page[0]!.props, anchor: "coffees-3" });
  assert.equal(copyBlock(page[1]!, products, page, manifest).props.anchor, "coffees-3");
  assert.equal(copyBlock(page[2]!, products, page, manifest).props.anchor, "");
  const year = at("menu-2026");
  assert.equal(copyBlock(year, products, [...page, year], manifest).props.anchor, "menu-2026-2");
  assert.equal(copyBlock(year, products, page, manifest).props.anchor, "menu-2026", "free on that page");
});

test("the copy's links to itself follow its anchor; the others do not change", () => {
  const rule = (kind: "anchor" | "link") => ({ label: kind, required: false, rule: { kind } });
  const links = {
    label: "Links",
    required: false,
    rule: { kind: "list" as const, maxItems: 9, fields: { href: rule("link") } },
  };
  const faq = { type: "faq", version: 1, label: "Questions", fields: { anchor: rule("anchor"), links } };
  const block = { ...newBlock(faq), props: { anchor: "help", links: [{ href: "#help" }, { href: "#coffees" }] } };
  const copy = copyBlock(block, faq, [block], { ...manifest, blocks: [faq] });
  assert.deepEqual(copy.props, { anchor: "help-2", links: [{ href: "#help-2" }, { href: "#coffees" }] });
  assert.equal(block.props.anchor, "help");
});
