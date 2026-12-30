import type { Rule } from "./fields.ts";

/** `es` or `pt-br`. It starts the addresses in that language: `/es/pricing`. */
export const LANGUAGE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/;

/** The one an address is in, if it starts like those of a language. Only the site knows if it has it. */
export const languageAt = (path: string): string | undefined => {
  const first = path.split("/")[1] ?? "";
  return LANGUAGE.test(first) ? first : undefined;
};

/** What each language can have of its own: texts, and where they or an image lead. */
export type Translatable = Extract<Rule, { kind: "text" | "link" | "media" | "video" }>;
export const isTranslatable = (rule: Rule): rule is Translatable =>
  ["text", "link", "media", "video"].includes(rule.kind);

/**
 * Where a field is in another language: `items.0.name` is `items.0.@es.name`. Being next to the
 * original, it follows it when the list is sorted or the section is copied.
 */
export function fieldIn(field: string, language: string | undefined): string {
  const { path } = splitField(field);
  return language ? path.replace(/[^.]*$/, `@${language}.$&`) : path;
}

/** The opposite. Without `language`, it is in the main one. */
export function splitField(field: string): { path: string; language?: string } {
  const [, before = "", language, name = ""] = field.match(/^(.*?)@([a-z0-9-]+)(?:\.(.*))?$/) ?? [];
  return language ? { path: (before + name).replace(/\.$/, ""), language } : { path: field };
}

/** `/pricing` is `/es/pricing`. */
export const pathIn = (path: string, language: string | undefined): string =>
  !language ? path : path === "/" ? `/${language}` : `/${language}${path}`;
