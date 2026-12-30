import type { Document } from "@inkrivet/client/studio";
import { type Language, languagesOf, mainLanguage, otherLanguages, withLanguages } from "./translations.ts";

export type Page = Document["pages"][number];
export type Block = Page["blocks"][number];

export interface Target {
  pageId: string;
  blockId: string;
  /** Dotted path inside the block, as in Rust's errors: `items.0.name`. */
  field: string;
}

export function blockAt(document: Document, pageId: string, blockId: string) {
  const page = document.pages.find((page) => page.id === pageId);
  return page?.blocks.find((block) => block.id === blockId);
}

export function readField(document: Document, target: Target): unknown {
  let value: unknown = blockAt(document, target.pageId, target.blockId)?.props;
  for (const key of target.field.split(".")) value = (value as Record<string, unknown> | undefined)?.[key];
  return value;
}

/** A content change, as data: it applies just as well to another revision of the document. */
export type Command =
  /** `undefined` removes the field. */
  | ({ op: "field.set"; value: unknown } & Target)
  /** `after`: the sections before it, in order. It goes after the last one that still exists. */
  | { op: "block.insert"; pageId: string; block: Block; after: string[] }
  | { op: "block.order"; pageId: string; order: string[] }
  | { op: "block.show"; pageId: string; blockId: string; visible: boolean }
  | { op: "block.remove"; pageId: string; blockId: string }
  | { op: "page.insert"; pageId: string; page: Page }
  /** `aliases`: the addresses that lead to it. They replace whichever there were. */
  | { op: "page.move"; pageId: string; path: string; aliases: string[] }
  | { op: "page.seo"; pageId: string; field: keyof Page["seo"]; value: unknown }
  /** Whether visitors can see it. Not of the home page. */
  | { op: "page.show"; pageId: string; visible: boolean }
  /** Its link in the menu. Removed without `label`. */
  | { op: "page.menu"; pageId: string; label: string | undefined }
  /** Without `value`, it shows in the main language. `label` is its name in the menu. */
  | { op: "page.translate"; pageId: string; language: string; field: PageText; value: string | undefined }
  /** From the menu too, along with the addresses that led to it. */
  | { op: "page.remove"; pageId: string }
  | SiteCommand;

export type PageText = "title" | "description" | "label";

/** What every page shares. */
type SiteCommand =
  | { op: "site.set"; field: "name" | "footer"; value: string }
  /** How the whole site looks. Without `value`, as it does at first. */
  | { op: "site.style"; field: string; value: string | undefined }
  /** The footer, for now. */
  | { op: "site.translate"; language: string; field: "footer"; value: string | undefined }
  /** One it can be translated into: added, changed, or removed without `value`. What it says is kept. */
  | { op: "site.language"; language: string; value: Language | undefined }
  /** The one its texts are written in. */
  | { op: "site.mainLanguage"; value: Language }
  /** One of the menu that leads outside the site: added, changed, or removed without `value`. */
  | { op: "site.link"; id: string; value: MenuLink | undefined }
  /** Order of the menu, by `linkId`. */
  | { op: "site.menu"; order: string[] }
  /** Order of the pages, which only shows where the entries of a collection are listed. */
  | { op: "site.pages"; order: string[] };

type BlockCommand = Extract<Command, { op: `block.${string}` | "field.set" }>;

export type MenuLink = Document["globals"]["navigation"][number];

/** What tells a link of the menu apart: its page, or its own if it leads outside the site. */
export const linkId = ({ pageId, id }: MenuLink) => pageId ?? id ?? "";

/** Those that lead outside the site. */
const outerLinks = ({ globals }: Document) => globals.navigation.filter(({ pageId }) => pageId === undefined);

export const menuLabel = (document: Document, pageId: string) =>
  document.globals.navigation.find((link) => link.pageId === pageId)?.label;

/** Addresses that redirect to that page. */
export const aliasesOf = (document: Document, pageId: string) =>
  document.redirects.filter((redirect) => redirect.pageId === pageId).map(({ from }) => from);

/** The links of the menu, in its order. */
const menuOrder = ({ globals }: Document) => globals.navigation.map(linkId);

/** Copy of the document with the change. What it does not touch keeps its identity. */
export function apply(document: Document, command: Command): Document {
  if (command.op === "site.set") {
    return { ...document, globals: { ...document.globals, [command.field]: command.value } };
  }
  if (command.op === "site.style") {
    const { style: before, ...rest } = document;
    const style = write(before ?? {}, [command.field], command.value) as Record<string, string>;
    // The server does not keep an empty one.
    return Object.keys(style).length ? { ...rest, style } : rest;
  }
  if (command.op === "site.translate") {
    const { language, field, value } = command;
    return { ...document, globals: translate(document.globals, [language, field], value) };
  }
  if (command.op === "site.language") {
    const { language, value } = command;
    const all = languagesOf(document);
    const at = all.findIndex(({ code }) => code === language);
    // It cannot be translated into the one it is written in.
    if (at === 0) return document;
    if (at < 0) return value ? withLanguages(document, [...all, value]) : document;
    return withLanguages(document, value ? all.with(at, value) : all.toSpliced(at, 1));
  }
  if (command.op === "site.mainLanguage") {
    const { value } = command;
    return withLanguages(document, [value, ...otherLanguages(document).filter(({ code }) => code !== value.code)]);
  }
  if (command.op === "site.menu") {
    const navigation = reorder(document.globals.navigation, command.order, linkId);
    return { ...document, globals: { ...document.globals, navigation } };
  }
  if (command.op === "site.link") {
    const { id, value } = command;
    const before = document.globals.navigation;
    const at = before.findIndex((link) => link.id === id);
    if (at < 0 && !value) return document;
    const navigation = !value ? before.toSpliced(at, 1) : at < 0 ? [...before, value] : before.with(at, value);
    return { ...document, globals: { ...document.globals, navigation } };
  }
  if (command.op === "site.pages") {
    return { ...document, pages: reorder(document.pages, command.order, ({ id }) => id) };
  }
  const { pageId } = command;
  const { pages, globals, redirects } = document;
  const update = (change: (page: Page) => Page) => pages.map((page) => (page.id === pageId ? change(page) : page));
  const elsewhere = redirects.filter((redirect) => redirect.pageId !== pageId);
  const unlinked = globals.navigation.filter((link) => link.pageId !== pageId);
  if (command.op === "page.insert") {
    // A page takes its address even if that one used to redirect to another.
    const free = redirects.filter(({ from }) => from !== command.page.path);
    return { ...document, pages: [...pages, command.page], redirects: free };
  }
  // Someone else may have removed it: no links to it must remain, and a leftover can go.
  const unlinking = command.op === "page.menu" && command.label === undefined;
  if (!unlinking && !pages.some(({ id }) => id === pageId)) return document;
  switch (command.op) {
    case "page.move": {
      const { path, aliases } = command;
      const added = aliases.map((from) => ({ from, pageId }));
      return {
        ...document,
        pages: update((page) => ({ ...page, path })),
        redirects: [...elsewhere, ...added].filter(({ from }) => from !== path),
      };
    }
    case "page.seo":
      return {
        ...document,
        pages: update((page) => ({ ...page, seo: { ...page.seo, [command.field]: command.value } })),
      };
    case "page.show":
      return {
        ...document,
        pages: update(({ hidden: _, ...page }) => (command.visible ? page : { ...page, hidden: true })),
      };
    case "page.menu": {
      const { label } = command;
      const { navigation } = globals;
      const linked = unlinked.length < navigation.length;
      const next =
        label === undefined
          ? unlinked
          : linked
            ? navigation.map((link) => (link.pageId === pageId ? { ...link, label } : link))
            : [...navigation, { pageId, label }];
      return { ...document, globals: { ...globals, navigation: next } };
    }
    case "page.translate": {
      const { language, field, value } = command;
      if (field !== "label") {
        return { ...document, pages: update((page) => translate(page, [language, field], value)) };
      }
      const navigation = globals.navigation.map((link) =>
        link.pageId === pageId ? translate(link, [language], value) : link,
      );
      return { ...document, globals: { ...globals, navigation } };
    }
    case "page.remove":
      return {
        ...document,
        pages: pages.filter(({ id }) => id !== pageId),
        globals: { ...globals, navigation: unlinked },
        redirects: elsewhere,
      };
    default:
      return { ...document, pages: update((page) => ({ ...page, blocks: applyTo(page.blocks, command) })) };
  }
}

function applyTo(blocks: Block[], command: BlockCommand): Block[] {
  const update = (id: string, change: (block: Block) => Block) =>
    blocks.map((block) => (block.id === id ? change(block) : block));
  switch (command.op) {
    case "field.set":
      return update(command.blockId, (block) => ({
        ...block,
        props: write(block.props, command.field.split("."), command.value) as Block["props"],
      }));
    case "block.insert":
      return blocks.toSpliced(blocks.findLastIndex(({ id }) => command.after.includes(id)) + 1, 0, command.block);
    case "block.order":
      return reorder(blocks, command.order, ({ id }) => id);
    case "block.show":
      return update(command.blockId, (block) => ({ ...block, visible: command.visible }));
    case "block.remove":
      return blocks.filter(({ id }) => id !== command.blockId);
  }
}

/** The ones `order` does not mention stay behind whichever was in front of them. */
function reorder<Item>(items: Item[], order: string[], idOf: (item: Item) => string): Item[] {
  const result = order.flatMap((id) => items.filter((item) => idOf(item) === id));
  items.forEach((item, index) => {
    if (!order.includes(idOf(item))) result.splice(index && result.indexOf(items[index - 1]!) + 1, 0, item);
  });
  return result;
}

/** Leaves nothing behind when removing the last one. */
const translate = <Of extends { translations?: object }>(owner: Of, path: string[], value: string | undefined): Of =>
  write(owner, ["translations", ...path], value || undefined, true) as Of;

/** `tidy`: what is left empty on the way goes too. So does what is said in another language, `@es`. */
function write(container: unknown, [key, ...rest]: string[], value: unknown, tidy = key!.startsWith("@")): unknown {
  const copy = (Array.isArray(container) ? [...container] : { ...(container as object) }) as Record<string, unknown>;
  const next = rest.length ? write(copy[key!], rest, value, tidy || undefined) : value;
  const left = tidy && rest.length > 0 && !Object.keys(next as object).length;
  if (next === undefined || left) delete copy[key!];
  else copy[key!] = next;
  return copy;
}

/** Equality of JSON values. Ignores key order: the server reorders them. */
export function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

export interface Change {
  /** What I did. */
  command: Command;
  /** The affected page, except for what all of them share. */
  page?: Page;
  /** The affected section, if it is just one. */
  block?: Block;
  /** The other person's value, if I changed a field. */
  theirs?: unknown;
  /** `both`: the other person changed the same thing. `gone`: there is nowhere to put it. */
  kind: "mine" | "both" | "gone";
}

/**
 * What I changed since `base`, against what someone else saved meanwhile. Applied in order
 * on top of `remote`, they keep both my work and theirs.
 */
export function conflictChanges(base: Document, local: Document, remote: Document): Change[] {
  const find = (document: Document, id: string) => document.pages.find((page) => page.id === id);
  const kept = local.pages.flatMap((page): Change[] => {
    const pageId = page.id;
    const theirs = find(remote, pageId);
    const known = find(base, pageId);
    // If I added it in a save that got no answer, it is already on the server.
    const before = known ?? theirs;
    const origin = known ? base : remote;
    const menu = pageMenu(base, local, remote, page);
    const words = pageWords(base, local, remote, page);
    if (!before)
      return [{ command: { op: "page.insert", pageId, page }, page, kind: "mine" }, ...menu, ...words.filter(isLabel)];
    return [
      ...blockChanges(page, before.blocks, theirs?.blocks),
      ...pageFields(page, before, theirs, origin, local, remote),
      ...menu,
      ...words,
    ];
  });
  const removed = base.pages.flatMap((page): Change[] => {
    const theirs = find(remote, page.id);
    if (!theirs || find(local, page.id)) return [];
    const kind = equal(theirs, page) ? "mine" : "both";
    return [{ command: { op: "page.remove", pageId: page.id }, page: theirs, kind }];
  });
  return [...kept, ...removed, ...siteChanges(base, local, remote)];
}

/** The rest goes with the page. */
const isLabel = ({ command }: Change) => command.op === "page.translate" && command.field === "label";

function siteChanges(base: Document, local: Document, remote: Document): Change[] {
  const changes: Change[] = [];
  for (const field of ["name", "footer"] as const) {
    const [old, value, theirs] = [base, local, remote].map(({ globals }) => globals[field]);
    if (value === old || value === theirs) continue;
    changes.push({ command: { op: "site.set", field, value: value! }, theirs, kind: theirs === old ? "mine" : "both" });
  }
  for (const field of new Set([base, local].flatMap(({ style }) => Object.keys(style ?? {})))) {
    const [old, value, theirs] = [base, local, remote].map(({ style }) => style?.[field]);
    if (value === old || value === theirs) continue;
    changes.push({ command: { op: "site.style", field, value }, theirs, kind: theirs === old ? "mine" : "both" });
  }
  const mains = [base, local, remote].map(mainLanguage);
  if (!equal(mains[1], mains[0]) && !equal(mains[1], mains[2])) {
    const kind = equal(mains[2], mains[0]) ? "mine" : "both";
    changes.push({ command: { op: "site.mainLanguage", value: mains[1]! }, theirs: mains[2], kind });
  }
  const spoken = (document: Document) => [
    ...otherLanguages(document).map(({ code }) => code),
    ...Object.keys(document.globals.translations ?? {}),
  ];
  for (const language of new Set([base, local].flatMap(spoken))) {
    const [old, value, theirs] = [base, local, remote].map(({ globals }) => globals.translations?.[language]?.footer);
    if (value !== old && value !== theirs) {
      const command: Command = { op: "site.translate", language, field: "footer", value };
      changes.push({ command, theirs, kind: theirs === old ? "mine" : "both" });
    }
    const [before, now, there] = [base, local, remote].map((document) =>
      otherLanguages(document).find(({ code }) => code === language),
    );
    if (!equal(now, before) && !equal(now, there)) {
      const kind = equal(there, before) ? "mine" : "both";
      changes.push({ command: { op: "site.language", language, value: now }, theirs: there, kind });
    }
  }
  for (const id of new Set([base, local].flatMap(outerLinks).map(linkId))) {
    const [old, value, theirs] = [base, local, remote].map((document) =>
      outerLinks(document).find((link) => link.id === id),
    );
    if (equal(value, old) || equal(value, theirs)) continue;
    changes.push({ command: { op: "site.link", id, value }, theirs, kind: equal(theirs, old) ? "mine" : "both" });
  }
  const [old, order, theirs] = [base, local, remote].map(menuOrder) as [string[], string[], string[]];
  // New links go at the end: it only counts if they ended up somewhere else.
  const untouched = [...old.filter((id) => order.includes(id)), ...order.filter((id) => !old.includes(id))];
  // Last: it also places the ones just added.
  if (!equal(order, untouched) && !equal(order, theirs)) {
    changes.push({ command: { op: "site.menu", order }, kind: shuffled(old, theirs) ? "both" : "mine" });
  }
  if (moved(base.pages, local.pages) && moved(remote.pages, local.pages)) {
    const command: Command = { op: "site.pages", order: local.pages.map(({ id }) => id) };
    changes.push({ command, kind: moved(base.pages, remote.pages) ? "both" : "mine" });
  }
  return changes;
}

/** Address and data for search engines. */
function pageFields(
  page: Page,
  before: Page,
  theirs: Page | undefined,
  base: Document,
  local: Document,
  remote: Document,
): Change[] {
  const pageId = page.id;
  const changes: Change[] = [];
  const place = (document: Document, { path }: Page) => [path, aliasesOf(document, pageId).sort()];
  const [mine, old] = [place(local, page), place(base, before)];
  const their = theirs && place(remote, theirs);
  if (!equal(mine, old) && !equal(mine, their)) {
    const command: Command = { op: "page.move", pageId, path: page.path, aliases: aliasesOf(local, pageId) };
    changes.push({ command, page, theirs: theirs?.path, kind: !their ? "gone" : equal(their, old) ? "mine" : "both" });
  }
  for (const field of ["title", "description", "index"] as const) {
    const value = page.seo[field];
    if (value === before.seo[field] || value === theirs?.seo[field]) continue;
    const kind = !theirs ? "gone" : theirs.seo[field] === before.seo[field] ? "mine" : "both";
    changes.push({ command: { op: "page.seo", pageId, field, value }, page, theirs: theirs?.seo[field], kind });
  }
  if (!page.hidden !== !before.hidden && !page.hidden !== !theirs?.hidden) {
    changes.push({ command: { op: "page.show", pageId, visible: !page.hidden }, page, kind: theirs ? "mine" : "gone" });
  }
  return changes;
}

/** What a page says in other languages. */
function pageWords(base: Document, local: Document, remote: Document, page: Page): Change[] {
  const pageId = page.id;
  const read = (document: Document, language: string, field: PageText) =>
    field === "label"
      ? document.globals.navigation.find((link) => link.pageId === pageId)?.translations?.[language]
      : document.pages.find(({ id }) => id === pageId)?.translations?.[language]?.[field];
  const languages = [base, local].flatMap(({ pages, globals }) => [
    ...pages.filter(({ id }) => id === pageId).flatMap(({ translations }) => Object.keys(translations ?? {})),
    ...globals.navigation.flatMap(({ translations }) => Object.keys(translations ?? {})),
  ]);
  const exists = remote.pages.some(({ id }) => id === pageId);
  return [...new Set(languages)].flatMap((language) =>
    (["title", "description", "label"] as const).flatMap((field): Change[] => {
      const [old, value, theirs] = [base, local, remote].map((document) => read(document, language, field));
      if (value === old || value === theirs) return [];
      const kind = !exists ? "gone" : theirs === old ? "mine" : "both";
      return [{ command: { op: "page.translate", pageId, language, field, value }, page, theirs, kind }];
    }),
  );
}

function pageMenu(base: Document, local: Document, remote: Document, page: Page): Change[] {
  const pageId = page.id;
  const [old, label, theirs] = [base, local, remote].map((document) => menuLabel(document, pageId));
  if (label === old || label === theirs) return [];
  const exists = (document: Document) => document.pages.some(({ id }) => id === pageId);
  const kind = exists(base) && !exists(remote) ? "gone" : theirs === old ? "mine" : "both";
  return [{ command: { op: "page.menu", pageId, label }, page, theirs, kind }];
}

/** What each language says of a field counts as another field: `@es.title`. */
const flat = (props: Block["props"]): Block["props"] =>
  Object.fromEntries(
    Object.entries(props).flatMap(([name, value]) =>
      name.startsWith("@")
        ? Object.entries(value as object).map(([key, word]) => [`${name}.${key}`, word])
        : [[name, value]],
    ),
  );

function blockChanges(page: Page, base: Block[], remote: Block[] | undefined): Change[] {
  const { id: pageId, blocks } = page;
  const changes: Change[] = [];
  const find = (list: Block[] | undefined, id: string) => list?.find((block) => block.id === id);
  blocks.forEach((block, index) => {
    const blockId = block.id;
    const theirs = find(remote, blockId);
    // If I added it in a save that got no answer, it is already on the server.
    const before = find(base, blockId) ?? theirs;
    if (!before) {
      const after = blocks.slice(0, index).map(({ id }) => id);
      changes.push({
        command: { op: "block.insert", pageId, block, after },
        page,
        block,
        kind: remote ? "mine" : "gone",
      });
      return;
    }
    const [mine, old] = [flat(block.props), flat(before.props)];
    const others = theirs && flat(theirs.props);
    for (const field of new Set([...Object.keys(old), ...Object.keys(mine)])) {
      const value = mine[field];
      const their = others?.[field];
      if (equal(value, old[field]) || (theirs && equal(value, their))) continue;
      const kind = !theirs ? "gone" : equal(their, old[field]) ? "mine" : "both";
      changes.push({ command: { op: "field.set", pageId, blockId, field, value }, page, block, theirs: their, kind });
    }
    if (block.visible !== before.visible && block.visible !== theirs?.visible) {
      const { visible } = block;
      changes.push({
        command: { op: "block.show", pageId, blockId, visible },
        page,
        block,
        kind: theirs ? "mine" : "gone",
      });
    }
  });
  for (const block of base) {
    const theirs = find(remote, block.id);
    if (!theirs || find(blocks, block.id)) continue;
    const kind = equal(theirs, block) ? "mine" : "both";
    changes.push({ command: { op: "block.remove", pageId, blockId: block.id }, page, block: theirs, kind });
  }
  // Last: it also places the ones just added.
  if (remote && moved(base, blocks) && moved(remote, blocks)) {
    const order = blocks.map(({ id }) => id);
    changes.push({ command: { op: "block.order", pageId, order }, page, kind: moved(base, remote) ? "both" : "mine" });
  }
  return changes;
}

/** Whether the ones they share changed order. */
export const moved = (before: { id: string }[], after: { id: string }[]) =>
  shuffled(
    before.map(({ id }) => id),
    after.map(({ id }) => id),
  );

/** The same, with their IDs. */
const shuffled = (before: string[], after: string[]) =>
  !equal(
    before.filter((id) => after.includes(id)),
    after.filter((id) => before.includes(id)),
  );
