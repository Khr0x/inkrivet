import type { Document, Manifest } from "@inkrivet/client/studio";
import {
  type Column,
  type Field,
  type Fields,
  LIMITS,
  type Piece,
  type Question,
  type RichText,
  isTranslatable,
  plainText,
} from "@inkrivet/sdk/schema";
import type { Block, Page } from "./document.ts";

type Props = Record<string, unknown>;

export type Language = NonNullable<Document["languages"]>[number];

const ENGLISH: Language = { code: "en", label: "English" };

/** The first one is the main one, which texts are written in. */
export const languagesOf = ({ languages }: Document): Language[] => (languages?.length ? languages : [ENGLISH]);
export const mainLanguage = (document: Document) => languagesOf(document)[0]!;
/** Those the site can be translated into. */
export const otherLanguages = (document: Document) => languagesOf(document).slice(1);

/** Without the ones the site has if nothing is said. */
export function withLanguages({ languages: _, ...document }: Document, languages: Language[]): Document {
  const [main, ...others] = languages;
  return main!.code === ENGLISH.code && !others.length ? document : { ...document, languages };
}

const isProps = (value: unknown): value is Props =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Nothing to read: the main language shows instead. */
export const isBlank = (word: unknown) =>
  typeof word === "string" ? !word.trim() : !isProps(word) || !plainText(word as unknown as RichText).trim();

/** Something of a section that each language can have of its own. */
export interface Original {
  /** Where the original is, inside the section. */
  path: string;
  field: Field;
  value: unknown;
  /** Its translation, if there is one. */
  word: unknown;
  /** One of the options of a question, which are translated one by one. */
  option?: string;
}

const LABEL: Field = { label: "Question", required: true, rule: { kind: "text", maxLength: LIMITS.label, trim: true } };
const OPTION: Field = { label: "Option", required: true, rule: { kind: "text", maxLength: LIMITS.option, trim: true } };

/** What can be translated of a section, or of what is inside, in order. Not what it does not have. */
export function originals(fields: Fields, props: Props, language: string, prefix = ""): Original[] {
  const words = props[`@${language}`] as Props | undefined;
  return Object.entries(fields).flatMap(([name, field]): Original[] => {
    const { rule } = field;
    const value = props[name];
    const path = prefix + name;
    if (isTranslatable(rule)) return isBlank(value) ? [] : [{ path, field, value, word: words?.[name] }];
    if (!Array.isArray(value)) return [];
    switch (rule.kind) {
      case "list":
        return value.flatMap((item: Props, i) => originals(rule.fields, item, language, `${path}.${i}.`));
      case "questions":
        return (value as (Question & Props)[]).flatMap((question, i) =>
          questionTexts(question, language, `${path}.${i}`),
        );
      case "columns":
        return (value as Column[]).flatMap(({ pieces }, i) =>
          pieces.flatMap(({ type, props }: Piece, j) => {
            const known = rule.pieces.find((piece) => piece.type === type);
            return known ? originals(known.fields, props, language, `${path}.${i}.pieces.${j}.props.`) : [];
          }),
        );
      default:
        return [];
    }
  });
}

function questionTexts(question: Question & Props, language: string, path: string): Original[] {
  const { label, kind, options } = question;
  const words = question[`@${language}`] as { label?: string; options?: Record<string, string> } | undefined;
  const choices = kind === "choice" ? options : [];
  return [
    ...(isBlank(label) ? [] : [{ path: `${path}.label`, field: LABEL, value: label, word: words?.label }]),
    ...choices.map((option) => ({
      path: `${path}.options`,
      field: OPTION,
      value: option,
      word: words?.options?.[option],
      option,
    })),
  ];
}

/** Only words are missed: an image or a link are usually the same, and so is `24/7`. */
export const isMissing = ({ field, value, word }: Pick<Original, "field" | "value" | "word">) =>
  field.rule.kind === "text" && isBlank(word) && /\p{L}/u.test(plainText(value as RichText));

/** How many texts of a section still show in the main language. What is hidden does not show. */
export function countMissing(manifest: Manifest, block: Block, language: string): number {
  const known = manifest.blocks.find(({ type, version }) => type === block.type && version === block.version);
  if (!known || !block.visible) return 0;
  return originals(known.fields, block.props, language).filter(isMissing).length;
}

/** The same, of a page without its sections: what search engines show and its name in the menu. */
export function countPageMissing(document: Document, { id, seo, translations }: Page, language: string): number {
  const words = translations?.[language];
  const link = document.globals.navigation.find(({ pageId }) => pageId === id);
  return [
    [seo.title, words?.title],
    [seo.description, words?.description],
    [link?.label, link?.translations?.[language]],
  ].filter(([text, word]) => text?.trim() && !word?.trim()).length;
}

/** The same, of the whole site. */
export function countAllMissing(document: Document, manifest: Manifest, language: string): number {
  const { footer, translations, navigation } = document.globals;
  // Those to a page are counted with it.
  const outer = navigation.filter(
    (link) => !link.pageId && link.label.trim() && !link.translations?.[language]?.trim(),
  );
  return document.pages.reduce(
    (total, page) =>
      page.blocks.reduce(
        (total, block) => total + countMissing(manifest, block, language),
        total + countPageMissing(document, page, language),
      ),
    outer.length + (footer.trim() && !translations?.[language]?.footer?.trim() ? 1 : 0),
  );
}

/** What a visitor reads in that language, or in the main one, as Rust composes it. Links stay as they are written. */
export function localize(value: unknown, language?: string): unknown {
  if (Array.isArray(value)) return value.map((item) => localize(item, language));
  if (!isProps(value)) return value;
  const own = Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !key.startsWith("@"))
      .map(([key, inside]) => [key, localize(inside, language)]),
  );
  for (const [name, word] of Object.entries((language && (value[`@${language}`] as Props)) || {})) {
    const original = own[name];
    // The options of a question, by what they say in the main language.
    if (Array.isArray(original)) own[name] = original.map((option) => (word as Props)[option] || option);
    else if (!isBlank(word)) own[name] = withLevel(word as RichText, original);
  }
  return own;
}

/** The level of a heading is part of the design: it is the one of the original. */
export function withLevel(word: RichText, original: unknown): RichText {
  const level = isProps(original) ? (original as { level?: Exclude<RichText, string>["level"] }).level : undefined;
  if (typeof word === "string") return level && word ? { level, runs: [{ text: word }] } : word;
  const { level: _, ...rest } = word;
  return level ? { level, ...rest } : rest;
}

/** Only what is said in that language, in its place, to know if it changed. */
export function wordsOf(value: unknown, language: string): unknown {
  if (Array.isArray(value)) {
    const inside = value.map((item) => wordsOf(item, language) ?? null);
    return inside.some((words) => words !== null) ? inside : undefined;
  }
  if (!isProps(value)) return undefined;
  const inside = Object.entries(value)
    .map(([key, child]) => [
      key,
      key === `@${language}` ? child : key.startsWith("@") ? undefined : wordsOf(child, language),
    ])
    .filter(([, words]) => words !== undefined);
  return inside.length ? Object.fromEntries(inside) : undefined;
}

/** The ones something has words in. */
export function languagesIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(languagesIn);
  if (!isProps(value)) return [];
  return Object.entries(value).flatMap(([key, child]) => (key.startsWith("@") ? [key.slice(1)] : languagesIn(child)));
}

/** With other options. When only one is reworded, what it is called in other languages follows it. */
export function withOptions(question: Question, options: string[]): Question {
  const next: Record<string, unknown> = { ...question, options };
  if (options.length !== question.options.length) return next as unknown as Question;
  for (const [key, words] of Object.entries(question) as [string, { options?: Record<string, string> }][]) {
    if (!key.startsWith("@") || !words.options) continue;
    const renamed = new Map(question.options.map((option, i) => [option, options[i]!]));
    // Sorting them is not rewording them.
    const moved = options.some((option) => question.options.includes(option) && renamed.get(option) !== option);
    if (moved) continue;
    const names = Object.entries(words.options).map(([option, name]) => [renamed.get(option) ?? option, name]);
    next[key] = { ...words, options: Object.fromEntries(names) };
  }
  return next as unknown as Question;
}
