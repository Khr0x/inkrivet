import type { Document } from "@inkrivet/client/studio";
import { type Block, equal, linkId, moved } from "./document.ts";
import { languagesIn, languagesOf, localize, wordsOf } from "./translations.ts";

type Page = Document["pages"][number];
type Kind = "added" | "removed" | "changed";

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface BlockChange {
  kind: Kind;
  block: Block;
  fields: FieldChange[];
  /** Only if it changed: whether it is now visible on the site. */
  visible?: boolean;
}

export interface PageChange {
  kind: Kind;
  page: Page;
  /** `path`, `layout`, `hidden`, `title`, `description` or `index`. In another language, `@es.title`. */
  fields: FieldChange[];
  blocks: BlockChange[];
  reordered: boolean;
}

export interface Summary {
  pages: PageChange[];
  /**
   * `theme`, `style.palette`, `name`, `navigation`, `footer`, `languages` or `redirects`:
   * they affect the whole site. `order` is the one of the entries, by their page. In another language, `@es.footer`.
   */
  site: FieldChange[];
}

/**
 * What changes for visitors when publishing `after` over `before`. A hidden page is not there for
 * them; with `hidden`, those count too.
 */
export function summarize(before: Document | null, after: Document, { hidden = false } = {}): Summary {
  if (hidden) return compareAll(before, after);
  return compareAll(before && withoutHidden(before), withoutHidden(after));
}

/** Whether there is something to publish. */
export function hasChanges(before: Document | null, after: Document): boolean {
  if (before === after) return false;
  const { pages, site } = summarize(before, after);
  return pages.length > 0 || site.length > 0;
}

/** Without the hidden pages, nor the links to them. */
function withoutHidden(document: Document): Document {
  const hidden = new Set(document.pages.filter((page) => page.hidden).map(({ id }) => id));
  if (!hidden.size) return document;
  const navigation = document.globals.navigation.filter(({ pageId }) => !pageId || !hidden.has(pageId));
  return {
    ...document,
    globals: { ...document.globals, navigation },
    pages: document.pages.filter(({ id }) => !hidden.has(id)),
  };
}

function compareAll(before: Document | null, after: Document): Summary {
  const pages: PageChange[] = [];
  const plain = { fields: [], blocks: [], reordered: false };
  for (const page of after.pages) {
    const old = before?.pages.find(({ id }) => id === page.id);
    if (!old) {
      pages.push({ kind: "added", page, ...plain });
      continue;
    }
    const change: PageChange = {
      kind: "changed",
      page,
      fields: compare(pageFields(old), pageFields(page)),
      blocks: compareBlocks(old.blocks, page.blocks),
      reordered: moved(old.blocks, page.blocks),
    };
    if (change.fields.length || change.blocks.length || change.reordered) pages.push(change);
  }
  for (const page of before?.pages ?? []) {
    if (!after.pages.some(({ id }) => id === page.id)) pages.push({ kind: "removed", page, ...plain });
  }
  if (!before) return { pages, site: [] };
  const site = compare(siteFields(before), siteFields(after));
  const [old, order] = [before, after].map(({ pages }) => pages.filter(({ collection }) => collection)) as [
    Page[],
    Page[],
  ];
  if (moved(old, order)) {
    site.push({ field: "order", before: old.map(({ id }) => id), after: order.map(({ id }) => id) });
  }
  return { pages, site };
}

/** `{ es: { title } }` is `@es.title`. */
const flat = (translations: Record<string, object> = {}) =>
  Object.fromEntries(
    Object.entries(translations).flatMap(([language, words]) =>
      Object.entries(words).map(([field, word]) => [`@${language}.${field}`, word]),
    ),
  );

const pageFields = ({ path, layout, hidden = false, seo, translations }: Page) => ({
  path,
  layout,
  hidden,
  ...seo,
  ...flat(translations),
});
const siteFields = (document: Document) => {
  const { theme, style = {}, globals, redirects } = document;
  const { translations, navigation, ...rest } = globals;
  const spoken = new Set(navigation.flatMap((link) => Object.keys(link.translations ?? {})));
  const menu = (language: string) =>
    Object.fromEntries(navigation.map((link) => [linkId(link), link.translations?.[language]]));
  return {
    theme,
    ...Object.fromEntries(Object.entries(style).map(([name, value]) => [`style.${name}`, value])),
    ...rest,
    navigation: navigation.map((link) => ({ id: linkId(link), label: link.label, href: link.href })),
    ...flat(translations),
    ...Object.fromEntries([...spoken].map((language) => [`@${language}.navigation`, menu(language)])),
    languages: languagesOf(document),
    redirects,
  };
};

function compareBlocks(before: Block[], after: Block[]): BlockChange[] {
  const changes: BlockChange[] = [];
  for (const block of after) {
    const old = before.find(({ id }) => id === block.id);
    if (!old) changes.push({ kind: "added", block, fields: [] });
    else if (!equal(old, block)) {
      const visible = old.visible === block.visible ? {} : { visible: block.visible };
      changes.push({ kind: "changed", block, fields: compareProps(old.props, block.props), ...visible });
    }
  }
  const removed = before.filter(({ id }) => !after.some((block) => block.id === id));
  return [...changes, ...removed.map((block): BlockChange => ({ kind: "removed", block, fields: [] }))];
}

/** What changes in other languages, as `@es.title`, with all that is read there before and after. */
function compareProps(before: Block["props"], after: Block["props"]): FieldChange[] {
  const read = (props: Block["props"], language?: string) => localize(props, language) as Block["props"];
  const said = (props: Block["props"], language: string, field: string) => [
    (props[`@${language}`] as Block["props"] | undefined)?.[field],
    wordsOf(props[field], language),
  ];
  const changes = compare(read(before), read(after));
  for (const language of new Set([before, after].flatMap(languagesIn))) {
    const [old, now] = [read(before, language), read(after, language)];
    for (const field of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (equal(said(before, language, field), said(after, language, field))) continue;
      changes.push({ field: `@${language}.${field}`, before: old[field], after: now[field] });
    }
  }
  return changes;
}

function compare(before: Record<string, unknown>, after: Record<string, unknown>): FieldChange[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((field) => !equal(before[field], after[field]))
    .map((field) => ({ field, before: before[field], after: after[field] }));
}
