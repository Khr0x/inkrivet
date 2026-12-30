/** Heading levels, as in `<h1>` to `<h6>`. */
export type Level = 1 | 2 | 3 | 4 | 5 | 6;

/** A stretch of text that looks the same from start to end. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** One of those the field offers. On the page it is `data-tone`, and the site says what it means. */
  color?: string;
  /** See `isLink`. */
  link?: string;
}

export interface Formatted {
  /** Without it, the one the component uses. */
  level?: Level;
  runs: readonly Run[];
}

/** Without any format it is just the text, so a plain text field can become one of these. */
export type RichText = string | Formatted;

export const runsOf = (value: RichText): readonly Run[] =>
  typeof value === "string" ? (value ? [{ text: value }] : []) : value.runs;

/** What it says, without its format: for a title, an attribute or a search. */
export const plainText = (value: RichText) =>
  typeof value === "string" ? value : value.runs.map(({ text }) => text).join("");

/** Internal path (`/tastings`) or an anchor on the same page (`#coffees`). */
export const INTERNAL_LINK = /^(?:#[a-z0-9-]+|\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?)$/;
const EXTERNAL_LINK = /^(?:(?:https?:\/\/|mailto:)[!#-;=?-~]+|tel:\+?[0-9]{3,15})$/;

/** Within the site, another site, an email or a phone. Anything else, such as `javascript:`, is not a link. */
export const isLink = (href: string) => INTERNAL_LINK.test(href) || (href.length <= 2000 && EXTERNAL_LINK.test(href));

/** The first one goes inside the others. */
const TAGS = [
  ["strike", "s"],
  ["underline", "u"],
  ["italic", "em"],
  ["bold", "strong"],
] as const;
/** What the name of a color can have, since it becomes an attribute. */
export const COLOR = /^[a-zA-Z][a-zA-Z0-9-]*$/;

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\u00a0", "&nbsp;");

/**
 * The same HTML on the site and while it is edited. Only writes `strong`, `em`, `u`, `s`, `a` and
 * the `span` of a color. Line breaks stay as they are: `Text.astro` makes them show.
 */
export function toHtml(value: RichText): string {
  let html = "";
  let open: string | undefined;
  const enter = (href: string | undefined) => {
    if (href === open) return;
    if (open !== undefined) html += "</a>";
    if (href !== undefined) html += `<a href="${escapeHtml(href)}">`;
    open = href;
  };
  for (const { text, link, color, ...marks } of runsOf(value)) {
    enter(link !== undefined && isLink(link) ? link : undefined);
    let inner = escapeHtml(text);
    for (const [mark, tag] of TAGS) if (marks[mark]) inner = `<${tag}>${inner}</${tag}>`;
    html += color && COLOR.test(color) ? `<span data-tone="${color}">${inner}</span>` : inner;
  }
  enter(undefined);
  return html;
}
