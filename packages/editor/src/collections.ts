import type { Document, Manifest } from "@inkrivet/client/studio";
import { PARTS, type RichText, plainText } from "@inkrivet/sdk/schema";
import { newBlock } from "./blocks.ts";
import { newPiece } from "./columns.ts";
import type { Block, Page } from "./document.ts";
import { newColumns } from "./fields.ts";
import { newPage } from "./pages.ts";

export type Collection = NonNullable<Manifest["collections"]>[number];

/** The one a page is an entry of. */
export const collectionOf = (manifest: Manifest, page: Page): Collection | undefined =>
  page.collection === undefined ? undefined : manifest.collections?.find(({ name }) => name === page.collection);

/** Whether it holds the data of an entry: always there, the first one, and never on another page. */
export const isEntryBlock = (manifest: Manifest, { type }: Pick<Block, "type">): boolean =>
  !!manifest.collections?.some(({ block }) => block === type);

/** What an entry is called, in one line. */
export const entryTitle = (manifest: Manifest, page: Page) => lineOf(page, collectionOf(manifest, page)?.title);

/** What search engines show of it, unless another text is written for them. */
export const entryDescription = (manifest: Manifest, page: Page) =>
  lineOf(page, collectionOf(manifest, page)?.description);

function lineOf({ blocks }: Page, field = ""): string {
  const text = blocks[0]?.props[field];
  return text
    ? plainText(text as RichText)
        .trim()
        .replace(/\s+/g, " ")
    : "";
}

/** In the order of the site, with the hidden ones too. */
export function entriesOf(document: Document, { name, date }: Collection): Page[] {
  const entries = document.pages.filter(({ collection }) => collection === name);
  if (!date) return entries;
  const day = (page: Page) => String(page.blocks[0]?.props[date] ?? "");
  // Of the same day, the last one added goes first.
  return entries.toReversed().sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0));
}

/** The day it is where the editor is. */
function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Hidden until someone shows it: empty and ready to write, or with a copy of what another one has. */
export function newEntry(
  manifest: Manifest,
  collection: Collection,
  { path, title }: { path: string; title: string },
  source?: Page,
): Page {
  const page = newPage(manifest, { path, title }, source);
  const known = manifest.blocks.find(({ type }) => type === collection.block)!;
  const blocks = source ? page.blocks : [newBlock(known), ...startOf(manifest, collection)];
  const [own, ...below] = blocks as [Block, ...Block[]];
  const props: Block["props"] = { ...withoutWords(own.props, collection.title), [collection.title]: title };
  if (collection.date) props[collection.date] = today();
  return {
    ...page,
    collection: collection.name,
    hidden: true,
    // Search engines show its title and its description until others are written for them.
    seo: { title: "", description: "", index: true },
    blocks: [{ ...own, props }, ...below],
  };
}

/** Without what that field says in other languages, which is of another entry. */
function withoutWords(props: Block["props"], field: string): Block["props"] {
  const kept = Object.entries(props).flatMap(([name, value]) => {
    if (!name.startsWith("@")) return [[name, value]];
    const { [field]: _, ...words } = value as Block["props"];
    return Object.keys(words).length ? [[name, words]] : [];
  });
  return Object.fromEntries(kept);
}

/** The section to start writing in, if the collection has one. */
function startOf(manifest: Manifest, { start }: Collection): Block[] {
  const known = manifest.blocks.find(({ type }) => type === start?.block);
  if (!start || !known) return [];
  const block = newBlock(known);
  const row = Object.entries(known.fields).find(([, { rule }]) => rule.kind === "columns");
  const props: Block["props"] = { ...block.props, ...start.props };
  if (row?.[1].rule.kind === "columns") {
    const { pieces } = row[1].rule;
    const [column] = newColumns([PARTS]);
    const inside = start.pieces.flatMap((type) => pieces.filter((piece) => piece.type === type).map(newPiece));
    props[row[0]] = [{ ...column, pieces: inside }];
  }
  return [{ ...block, props }];
}
