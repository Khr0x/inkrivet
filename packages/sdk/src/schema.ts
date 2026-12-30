import { z } from "zod";

export { MAX_ENTRIES } from "./collection.ts";
export { type Column, MAX_COLUMNS, MIN_SPAN, PARTS, type Piece } from "./columns.ts";
export { formatDate, isDate } from "./date.ts";
export type { Field, Fields } from "./fields.ts";
export { LIMITS, QUESTION_KINDS, type Question, type QuestionKind } from "./form.ts";
export { type Translatable, fieldIn, isTranslatable, pathIn, splitField } from "./language.ts";
export * from "./look.ts";
export * from "./rich-text.ts";
export { playerOf, startAt, startOf, toVideo } from "./video.ts";
import { MAX_ENTRIES } from "./collection.ts";
import { type Column, MIN_SPAN, PARTS } from "./columns.ts";
import { isDate } from "./date.ts";
import type { Field, Fields, Rule, SelectOption } from "./fields.ts";
import { LIMITS, QUESTION_KINDS } from "./form.ts";
import { LANGUAGE, isTranslatable } from "./language.ts";
import { isLink } from "./rich-text.ts";
import { VIDEO } from "./video.ts";

/**
 * Validates a whole block, the same way Rust does when publishing. It does not cover
 * what depends on the rest of the site: broken links, repeated anchors or missing images.
 */
export const blockSchema = (block: { fields: Fields }, languages: readonly string[] = []) =>
  objectSchema(block.fields, languages);

/** `languages` are the ones of the document, without the main one. */
function objectSchema(fields: Fields, languages: readonly string[]): z.ZodType {
  const own = Object.entries(fields).map(([name, f]) => {
    const schema = fieldSchema(f, languages);
    return [name, f.required ? schema : schema.optional()];
  });
  const words = Object.entries(fields)
    .filter(([, { rule }]) => isTranslatable(rule))
    .map(([name, f]) => [name, fieldSchema({ ...f, required: false }).optional()]);
  return translated(Object.fromEntries(own), languages, z.strictObject(Object.fromEntries(words)));
}

/** With what it says in other languages. Those the site no longer has stay, unused. */
function translated(own: z.ZodRawShape, languages: readonly string[], words: z.ZodObject) {
  const known = languages.map((code) => [`@${code}`, words.refine(some).optional()]);
  return z.looseObject({ ...own, ...Object.fromEntries(known) }).superRefine((value, context) => {
    for (const [key, words] of Object.entries(value)) {
      if (key in own) continue;
      const kept = key.startsWith("@") && LANGUAGE.test(key.slice(1)) && isObject(words) && some(words);
      if (!kept) context.addIssue({ code: "custom", path: [key], message: "unknown field" });
    }
  });
}

const some = (value: object) => Object.keys(value).length > 0;
const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Validates a single field. */
export function fieldSchema({ rule, required }: Field, languages: readonly string[] = []): z.ZodType {
  const pattern = (regex: RegExp) => {
    const schema = z.string().regex(regex);
    return required ? schema : z.union([z.literal(""), schema]);
  };
  switch (rule.kind) {
    case "text": {
      const schema = (rule.trim ? z.string().trim() : z.string()).max(rule.maxLength);
      const plain = required ? schema.min(1) : schema;
      return rule.format ? z.union([plain, formattedSchema(plain, rule.format)]) : plain;
    }
    case "integer":
      return z.int().min(rule.min).max(rule.max);
    case "select": {
      const schema = oneOf(rule.options);
      return rule.style ? schema.optional() : schema;
    }
    case "link":
      return z.string().refine((href) => (href ? isLink(href) : !required));
    case "anchor":
      return pattern(/^[a-z0-9-]+$/);
    case "media":
      return pattern(/^img_[a-zA-Z0-9_-]+$/);
    case "video":
      return pattern(VIDEO);
    case "date":
      return z.string().refine((day) => (day ? isDate(day) : !required));
    // How many it shows. Without a number, all of them.
    case "entries":
      return z.int().min(1).max(MAX_ENTRIES);
    case "list": {
      const schema = z.array(objectSchema(rule.fields, languages)).max(rule.maxItems);
      return required ? schema.min(1) : schema;
    }
    case "questions": {
      const schema = z
        .array(questionSchema(languages))
        .max(rule.maxItems)
        .refine((all) => unique<{ id: string }>(({ id }) => id)(all as { id: string }[]));
      return required ? schema.min(1) : schema;
    }
    case "columns":
      return columnsSchema(rule, required, languages);
  }
}

function columnsSchema(
  { maxItems, pieces }: Extract<Rule, { kind: "columns" }>,
  required: boolean,
  languages: readonly string[],
): z.ZodType {
  const piece = z.union(
    pieces.map(({ type, fields }) =>
      z.strictObject({
        id: z.string().regex(/^pc_[a-zA-Z0-9_-]+$/),
        type: z.literal(type),
        visible: z.boolean(),
        props: objectSchema(fields, languages),
      }),
    ),
  );
  const column = z.strictObject({
    id: z.string().regex(/^col_[a-zA-Z0-9_-]+$/),
    span: z.int().min(MIN_SPAN),
    pieces: z.array(piece),
  });
  return z
    .array(column)
    .min(1)
    .max(maxItems)
    .refine((columns) => {
      const all = (columns as Column[]).flatMap(({ pieces }) => pieces);
      return (
        columns.reduce((sum, { span }) => sum + span, 0) === PARTS &&
        unique<{ id: string }>(({ id }) => id)([...columns, ...all]) &&
        (all.length > 0 || !required)
      );
    });
}

type Format = NonNullable<Extract<Rule, { kind: "text" }>["format"]>;

/** `plain` is what the text has to comply with once its runs are joined. */
const formattedSchema = (plain: z.ZodType, { levels, colors = [] }: Format) =>
  z
    .strictObject({
      level: z
        .int()
        .refine((level) => (levels as readonly number[]).includes(level))
        .optional(),
      runs: z.array(runSchema.extend({ color: oneOf(colors).optional() })),
    })
    .refine(({ runs }) => plain.safeParse(runs.map(({ text }) => text).join("")).success);

const runSchema = z.strictObject({
  text: z.string().min(1),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  link: z.string().refine(isLink).optional(),
});

const oneOf = (options: readonly SelectOption[]) => z.enum(options.map(({ value }) => value));

const unique =
  <Item>(key: (item: Item) => string) =>
  (items: Item[]) =>
    new Set(items.map(key)).size === items.length;

const optionSchema = z
  .string()
  .min(1)
  .max(LIMITS.option)
  .refine((option) => option.trim() === option && !/\p{Cc}/u.test(option));

const questionWords = z.strictObject({
  label: z.string().trim().max(LIMITS.label).optional(),
  options: z.record(z.string(), z.string().max(LIMITS.option)).optional(),
});

const questionSchema = (languages: readonly string[]) =>
  translated(
    {
      id: z.string().regex(/^q_[a-zA-Z0-9_-]+$/),
      kind: z.enum(QUESTION_KINDS),
      label: z.string().trim().min(1).max(LIMITS.label),
      required: z.boolean(),
      options: z
        .array(optionSchema)
        .max(LIMITS.options)
        .refine(unique<string>((option) => option)),
    },
    languages,
    questionWords,
  ).refine((question) => {
    const { kind, options } = question as { kind: string; options: string[] };
    return kind !== "choice" || options.length > 0;
  });
