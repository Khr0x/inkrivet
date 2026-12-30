import type { Document, Issue, Manifest } from "@inkrivet/client/studio";
import { visit } from "./blocks.ts";
import { newId } from "./id.ts";
import {
  type Block,
  type Command,
  type MenuLink,
  type Page,
  aliasesOf,
  apply,
  equal,
  linkId,
  menuLabel,
} from "./document.ts";
import { type Language, mainLanguage, otherLanguages } from "./translations.ts";

/** What is decided about a page apart from its sections. */
export interface PageSettings {
  path: string;
  title: string;
  description: string;
  index: boolean;
  /** Text of its link in the menu; without it, the page is not linked. */
  label?: string;
}

export function settingsOf(document: Document, { id, path, seo }: Page): PageSettings {
  const label = menuLabel(document, id);
  return { path, ...seo, ...(label !== undefined && { label }) };
}

/** The same names Rust reserves. */
const RESERVED = ["admin", "api", "internal"];

/** Why that address cannot be used, with Rust's codes. */
export function pathProblem(document: Document, path: string, pageId?: string): Issue["code"] | undefined {
  if (!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path)) return "invalid_path";
  const root = path.split("/")[1]!;
  // `/es` is the site in Spanish.
  const taken = [...RESERVED, ...otherLanguages(document).map(({ code }) => code)];
  if (taken.includes(root)) return "reserved_path";
  if (document.pages.some((page) => page.path === path && page.id !== pageId)) return "duplicate_path";
}

/** `Offers / Café Day` is `/offers/cafe-day`. */
export function toPath(text: string): string {
  const segments = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split("/")
    .map((segment) => segment.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""));
  return `/${segments.filter(Boolean).join("/")}`;
}

/** The address its name suggests, without clashing with another. `inside`: of the one of a collection. */
export function freePath(document: Document, name: string, inside = ""): string {
  // With slashes it would be an address inside another, and here it is just a name.
  const own = toPath(name.replaceAll("/", " "));
  if (own === "/") return "";
  const base = inside + own;
  let path = base;
  for (let n = 2; pathProblem(document, path); n++) path = `${base}-${n}`;
  return path;
}

/** Blank, or with a copy of the sections of another. */
export function newPage(manifest: Manifest, { path, title }: { path: string; title: string }, source?: Page): Page {
  const id = newId("pg_");
  if (!source) {
    const seo = { title, description: "", index: true };
    return { id, path, layout: manifest.layouts[0]!, seo, blocks: [] };
  }
  // Anchors are only unique within their page: they are kept.
  const blocks = relink(source.blocks, manifest, source.path, path).map((block) => ({ ...block, id: newId("blk_") }));
  // Its title in other languages is the one of the other page.
  const { translations: _, ...rest } = source;
  return { ...rest, id, path, seo: { ...source.seo, title }, blocks };
}

/** What it takes to leave the page with those settings. `aliases`: its previous addresses. */
export function settingsCommands(
  document: Document,
  manifest: Manifest,
  page: Page,
  next: PageSettings,
  aliases = aliasesOf(document, page.id),
): Command[] {
  const pageId = page.id;
  const commands: Command[] = [];
  for (const field of ["title", "description", "index"] as const) {
    if (next[field] !== page.seo[field]) commands.push({ op: "page.seo", pageId, field, value: next[field] });
  }
  if (next.path !== page.path) {
    commands.push({ op: "page.move", pageId, path: next.path, aliases });
    commands.push(...linkCommands(document, manifest, page.path, next.path));
  }
  if (next.label !== menuLabel(document, pageId)) commands.push({ op: "page.menu", pageId, label: next.label });
  return commands;
}

/** To another site, an email or a phone. */
export const newLink = (): MenuLink => ({ id: newId("lnk_"), label: "", href: "" });

/** What every page shares, with the menu in its order. */
export type SiteSettings = Pick<Document["globals"], "name" | "footer" | "navigation">;

/** What it takes to leave the site with those settings. */
export function siteCommands(document: Document, next: SiteSettings): Command[] {
  const commands: Command[] = [];
  for (const field of ["name", "footer"] as const) {
    if (next[field] !== document.globals[field]) commands.push({ op: "site.set", field, value: next[field] });
  }
  const before = document.globals.navigation;
  for (const link of before) {
    if (next.navigation.some((other) => linkId(other) === linkId(link))) continue;
    const { pageId } = link;
    if (pageId) commands.push({ op: "page.menu", pageId, label: undefined });
    else commands.push({ op: "site.link", id: linkId(link), value: undefined });
  }
  for (const link of next.navigation) {
    const { pageId, label } = link;
    if (pageId) {
      if (label !== menuLabel(document, pageId)) commands.push({ op: "page.menu", pageId, label });
    } else if (
      !equal(
        link,
        before.find(({ id }) => id === link.id),
      )
    ) {
      commands.push({ op: "site.link", id: linkId(link), value: link });
    }
  }
  const order = next.navigation.map(linkId);
  const { navigation } = commands.reduce(apply, document).globals;
  if (!equal(navigation.map(linkId), order)) commands.push({ op: "site.menu", order });
  return commands;
}

/** What it takes to leave the site with those languages, the main one first. */
export function languageCommands(document: Document, [main, ...others]: Language[]): Command[] {
  const commands: Command[] = [];
  if (!equal(main, mainLanguage(document))) commands.push({ op: "site.mainLanguage", value: main! });
  const before = otherLanguages(document);
  for (const { code } of before)
    if (!others.some((language) => language.code === code))
      commands.push({ op: "site.language", language: code, value: undefined });
  for (const value of others)
    if (
      !equal(
        value,
        before.find(({ code }) => code === value.code),
      )
    )
      commands.push({ op: "site.language", language: value.code, value });
  return commands;
}

/** Section links have the address written in them: they follow it when it changes. */
function linkCommands(document: Document, manifest: Manifest, from: string, to: string): Command[] {
  return document.pages.flatMap((page) =>
    relink(page.blocks, manifest, from, to).flatMap((block, index) => {
      const { props } = page.blocks[index]!;
      return Object.keys(props)
        .filter((field) => JSON.stringify(block.props[field]) !== JSON.stringify(props[field]))
        .map(
          (field): Command => ({
            op: "field.set",
            pageId: page.id,
            blockId: block.id,
            field,
            value: block.props[field],
          }),
        );
    }),
  );
}

/** How many links on other pages lead to that address. */
export function countLinks(document: Document, manifest: Manifest, { id, path }: Page): number {
  let count = 0;
  for (const page of document.pages) {
    if (page.id === id) continue;
    eachLink(page.blocks, manifest, (href) => {
      if (href === path) count++;
      return href;
    });
  }
  return count;
}

const relink = (blocks: Block[], manifest: Manifest, from: string, to: string) =>
  eachLink(blocks, manifest, (href) => (href === from ? to : href));

const eachLink = (blocks: Block[], manifest: Manifest, change: (href: string) => string) =>
  blocks.map((block) => {
    const known = manifest.blocks.find(({ type, version }) => type === block.type && version === block.version);
    return known ? { ...block, props: visit(known.fields, block.props, "link", change) } : block;
  });
