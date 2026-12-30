import { type Collection, collectionProblem } from "./collection.ts";
import type { Fields, ValuesOf } from "./fields.ts";

export interface Block<Type extends string = string, F extends Fields = Fields> {
  /** Stable identifier: changing it leaves stored documents without a component. */
  type: Type;
  /** Incremented when stored documents stop being compatible. */
  version: number;
  label: string;
  fields: F;
}

/** Props the component of a block or a piece receives: `PropsOf<typeof hero>`. */
export type PropsOf<B extends { fields: Fields }> = ValuesOf<B["fields"]>;

export const defineBlock = <const Type extends string, F extends Fields>(block: Block<Type, F>): Block<Type, F> =>
  block;

export interface Site<
  Blocks extends readonly Block[] = readonly Block[],
  Layouts extends readonly string[] = readonly string[],
> {
  id: string;
  themes: readonly string[];
  /**
   * How the whole site looks, among the options it offers: only `style` fields. The panel
   * edits them apart, and layouts write them with `styleAttrs`. Those that start with `header`
   * or `footer`, such as `headerLayout`, are edited from that part of the page.
   */
  style?: Fields;
  layouts: Layouts;
  blocks: Blocks;
  /** Pages of the same kind, such as the posts of a blog. */
  // biome-ignore lint/suspicious/noExplicitAny: each one names fields of its own block
  collections?: readonly Collection<any>[];
}

function checkCollections({ collections = [], blocks }: Site) {
  const names = collections.map(({ name }) => name);
  collections.forEach((collection, i) => {
    const problem = collectionProblem(collection, blocks);
    if (problem) throw new Error(`collection ${collection.name} ${problem}`);
    if (names.indexOf(collection.name) !== i) throw new Error(`collection ${collection.name} is repeated`);
    const shared = collections.findIndex(({ block }) => block.type === collection.block.type) !== i;
    if (shared) throw new Error(`block ${collection.block.type} belongs to more than one collection`);
  });
  const listed = (fields: Fields, inside = false): void => {
    for (const { rule } of Object.values(fields)) {
      if (rule.kind === "list") listed(rule.fields, true);
      if (rule.kind === "columns") for (const { fields } of rule.pieces) listed(fields, true);
      if (rule.kind !== "entries") continue;
      if (inside) throw new Error("a listing of entries cannot be inside a list or a column");
      if (!names.includes(rule.collection)) throw new Error(`the site has no collection ${rule.collection}`);
    }
  };
  for (const { fields } of blocks) listed(fields);
}

/** Everything the content can use on this site. */
export function defineSite<const B extends readonly Block[], const L extends readonly string[]>(
  site: Site<B, L>,
): Site<B, L> {
  const types = site.blocks.map((block) => block.type);
  const repeated = types.find((type, i) => types.indexOf(type) !== i);
  if (repeated) throw new Error(`block ${repeated} is repeated`);
  for (const [name, { rule }] of Object.entries(site.style ?? {})) {
    // It becomes an attribute, such as `data-palette`.
    if (!/^(?!cms)[a-z]+(?:[A-Z][a-z]+)*$/.test(name)) throw new Error(`the site style ${name} can only have letters`);
    if (rule.kind !== "select" || !rule.style) throw new Error(`the site style ${name} is not a style field`);
  }
  for (const { type, fields } of site.blocks) {
    const forms = Object.values(fields).filter(({ rule }) => rule.kind === "questions");
    if (forms.length > 1) throw new Error(`block ${type} has more than one form`);
    const rows = Object.values(fields).filter(({ rule }) => rule.kind === "columns");
    if (rows.length > 1) throw new Error(`block ${type} has more than one row of columns`);
  }
  checkCollections(site);
  return site;
}
