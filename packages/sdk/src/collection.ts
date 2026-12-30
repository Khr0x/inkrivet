import { type Fields, type ValuesOf, field } from "./fields.ts";
import type { Block } from "./site.ts";

/** The most a listing can be limited to. Without a limit, it shows all of them. */
export const MAX_ENTRIES = 100;

/**
 * Pages of the same kind, such as the posts of a blog: they are added from their own list in
 * the panel. What each one says goes in its first section, whose block is only for them, and
 * below it any other section can go.
 */
export interface Collection<F extends Fields = Fields> {
  /** Stable identifier: changing it leaves stored entries without a collection. */
  name: string;
  /** What the panel calls all of them: `Blog`. */
  label: string;
  /** What it calls one of them: `Post`. */
  item: string;
  /** New ones go inside: `/blog` for `/blog/hello`. */
  path: string;
  block: Block<string, F>;
  /** The field with its name, which has to be a required text. */
  title: keyof F & string;
  /** The one search engines show, unless another text is written for them. */
  description?: keyof F & string;
  /** The one they are sorted by, the newest first. Without it, their order is chosen in the panel. */
  date?: keyof F & string;
  /** The section a new one brings below, to start writing: a row with those pieces. */
  start?: { block: Block; pieces: readonly string[]; props?: Readonly<Record<string, string>> };
}

export const defineCollection = <F extends Fields>(collection: Collection<F>): Collection<F> => collection;

/** What the component of a listing receives of each one. */
export interface Entry<F extends Fields = Fields> {
  href: string;
  /** Those of its first section, in the language of the page. */
  props: ValuesOf<F>;
}

/**
 * The entries of a collection that visitors can see, for a block that lists them. The panel
 * only asks how many: `entries({ label: "How many", of: blog })`. One per field of the block, not
 * inside lists or columns. On the page of an entry, that one is left out.
 */
export const entries = <F extends Fields>({ label, of }: { label: string; of: Collection<F> }) =>
  field<readonly Entry<F>[]>({ label }, { kind: "entries", collection: of.name });

/** Why a site cannot have it. */
export function collectionProblem({ name, path, block, ...collection }: Collection, blocks: readonly Block[]) {
  const { title, description, date, start } = collection;
  const rule = (field: string) => block.fields[field]?.rule.kind;
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return "can only have lowercase letters, numbers and hyphens in its name";
  if (!/^(?:\/[a-z0-9-]+)+$/.test(path)) return `cannot be at ${path}`;
  for (const { type } of [block, ...(start ? [start.block] : [])]) {
    if (!blocks.some((known) => known.type === type)) return `uses the block ${type}, which the site does not have`;
  }
  if (rule(title) !== "text" || !block.fields[title]!.required) return "needs a required text as its title";
  if (description && rule(description) !== "text") return "needs a text as its description";
  if (date && rule(date) !== "date") return "needs a date to be sorted by it";
  if (!start) return undefined;
  const row = Object.values(start.block.fields).find(({ rule }) => rule.kind === "columns")?.rule;
  const known = row?.kind === "columns" ? row.pieces.map(({ type }) => type) : [];
  const missing = start.pieces.find((type) => !known.includes(type));
  if (missing) return `starts with a piece ${missing}, which the block ${start.block.type} does not have`;
}
