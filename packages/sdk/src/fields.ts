import type { Question } from "./form.ts";
import { COLOR, type Level, type RichText } from "./rich-text.ts";

/**
 * Fields of a block. Each one is declared only once, and from there come its TypeScript
 * type, its validation in the browser and the rule Rust applies.
 */
export type Rule =
  | {
      kind: "text";
      maxLength: number;
      trim: boolean;
      format?: { levels: readonly Level[]; colors?: readonly SelectOption[] };
    }
  | { kind: "integer"; min: number; max: number; decimals?: number }
  | { kind: "select"; options: readonly SelectOption[]; style?: boolean }
  | { kind: "link" }
  | { kind: "anchor" }
  | { kind: "media" }
  | { kind: "video" }
  | { kind: "date" }
  | { kind: "entries"; collection: string }
  | { kind: "list"; maxItems: number; fields: Fields }
  | { kind: "questions"; maxItems: number; start: readonly Omit<Question, "id" | "names">[] }
  | { kind: "columns"; maxItems: number; pieces: readonly { type: string; label: string; fields: Fields }[] };

export interface SelectOption {
  value: string;
  label: string;
  /** A sample of what it paints, for the panel to draw it: `#1f3bff`. */
  colors?: readonly string[];
}

export interface Field<Value = unknown> {
  label: string;
  required: boolean;
  rule: Rule;
  /** Only exists for the type system. */
  readonly value?: Value;
}

export type Fields = { readonly [name: string]: Field };
export type ValuesOf<F extends Fields> = {
  [K in keyof F]: F[K] extends Field<infer Value> ? Value : never;
};

interface Options {
  label: string;
  /**
   * Requires a value to publish. The draft always accepts that it is missing. One that is not
   * required can be added to blocks already in use: without it, it is empty.
   */
  required?: boolean;
}

export const field = <Value>({ label, required = false }: Options, rule: Rule): Field<Value> => ({
  label,
  required,
  rule,
});

/** Plain text. `max` counts Unicode characters, without the spaces at the ends. */
export const text = (options: Options & { max: number }) =>
  field<string>(options, { kind: "text", maxLength: options.max, trim: true });

/** What each option is called, or also a sample of its colors. */
type Labels = Readonly<Record<string, string | Omit<SelectOption, "value">>>;
const optionsFrom = (labels: Labels): SelectOption[] =>
  Object.entries(labels).map(([value, option]) => ({
    value,
    ...(typeof option === "string" ? { label: option } : option),
  }));

/**
 * Text with format, line breaks and links, rendered with `Text.astro`. With `levels` it is a
 * heading: the first one is what the component uses until another is chosen. With `colors`, some
 * of its words can have one: `{ accent: "Accent" }` is `[data-tone="accent"]` in the styles.
 */
export function richText(options: Options & { max: number; levels?: readonly Level[]; colors?: Labels }) {
  const colors = optionsFrom(options.colors ?? {});
  const wrong = colors.find(({ value }) => !COLOR.test(value));
  if (wrong) throw new Error(`the color ${wrong.value} can only have letters, numbers and hyphens`);
  return field<RichText>(options, {
    kind: "text",
    maxLength: options.max,
    trim: true,
    format: { levels: options.levels ?? [], ...(colors.length && { colors }) },
  });
}

/**
 * Integer. Amounts go in the minor unit: with `decimals: 2`, the value 19500 is shown and
 * typed in the editor as 195.00.
 */
export const integer = (options: { label: string; min: number; max: number; decimals?: number }) => {
  const { min, max, decimals } = options;
  return field<number>({ ...options, required: true }, { kind: "integer", min, max, ...(decimals && { decimals }) });
};

/** Options such as `{ value: "Visible name" }`. */
export const select = <const O extends Readonly<Record<string, string>>>(options: { label: string; options: O }) =>
  field<keyof O & string>(
    { ...options, required: true },
    {
      kind: "select",
      options: Object.entries(options.options).map(([value, label]) => ({ value, label })),
    },
  );

/**
 * How the section looks, among the options the site offers. The panel shows it in its own
 * tab. A section without it uses the first option, so it can be added to blocks already in use.
 * An option that is about color can bring a sample: `{ label: "Forest", colors: ["#0b6b4f"] }`.
 *
 * Written as `data-<name>` on the element it changes, it shows on the canvas without waiting for
 * the server. And with three sizes or more it can be dragged there: the space around the section
 * if it changes its padding, and a text written on the page if it changes its font size.
 *
 * Two sets of values are drawn instead of named: `left`, `center` and `right`, which also go in
 * the bar of the texts they align, and the nine places of a photo (`top-left`, `top`…, `center`).
 *
 * Options named only with `SIZES` (`None`, `XS`, `SM`…) are shown from the smallest to the largest,
 * whichever goes first.
 */
export const style = <const O extends Labels>({ label, options }: { label: string; options: O }) =>
  field<keyof O & string>({ label }, { kind: "select", options: optionsFrom(options), style: true });

/**
 * A page of the site (`/tastings`), a section of the same page (`#coffees`), or outside of it:
 * a web address, `mailto:` or `tel:`.
 */
export const link = (options: Options) => field<string>(options, { kind: "link" });

/** Anchor name that the component sets as `id`, without `#`. */
export const anchor = (options: Options) => field<string>(options, { kind: "anchor" });

/** Image from the library. The component resolves it with `ctx.media(id)`. */
export const media = (options: Options) => field<string>(options, { kind: "media" });

/** A video on YouTube or Vimeo, rendered with `Video.astro`. The panel takes any of its addresses. */
export const video = (options: Options) => field<string>(options, { kind: "video" });

/** A day, such as the one of a post: `2026-03-31`. The component shows it with `formatDate`. */
export const date = (options: Options) => field<string>(options, { kind: "date" });

export const list = <const F extends Fields>(options: Options & { max: number; of: F }) =>
  field<ValuesOf<F>[]>(options, { kind: "list", maxItems: options.max, fields: options.of });

type Start = Pick<Question, "kind" | "label"> & Partial<Pick<Question, "required" | "options">>;

/**
 * What visitors are asked, rendered with `Form.astro`. The questions are edited in the
 * panel; `start` are the ones a new section brings. One per block.
 */
export const questions = (options: Options & { max: number; start: readonly Start[] }) =>
  field<readonly Question[]>(options, {
    kind: "questions",
    maxItems: options.max,
    start: options.start.map(({ kind, label, required = false, options = [] }) => ({ kind, label, required, options })),
  });
