import type { Asset, Document, Issue, Manifest } from "@inkrivet/client/studio";
import {
  type Language,
  type PieceDefinition,
  entryTitle,
  findPiece,
  formatDecimal,
  isEntryBlock,
  percent,
} from "@inkrivet/editor";
import {
  SIZES,
  type Area,
  type Column,
  LIMITS,
  MAX_ENTRIES,
  type Piece,
  type Question,
  type QuestionKind,
  type RichText,
  areaOf,
  fieldIn,
  formatDate,
  plainText,
  runsOf,
  splitField,
} from "@inkrivet/sdk/schema";
import {
  AlignLeft,
  ClipboardList,
  Columns3,
  FileText,
  GalleryVerticalEnd,
  Heading,
  Image,
  Images,
  LayoutList,
  List,
  ListCollapse,
  type LucideIcon,
  Minus,
  PanelTop,
  Quote,
  SquareMousePointer,
  SquarePlay,
  Type,
} from "lucide-react";

export type Page = Document["pages"][number];
export type Block = Page["blocks"][number];
export type FieldDefinition = Manifest["blocks"][number]["fields"][string];
export type Rule = FieldDefinition["rule"];
export type SelectOption = Extract<Rule, { kind: "select" }>["options"][number];

const answers: Record<QuestionKind, string> = {
  name: "A person's name",
  text: "Short text",
  message: "Long text",
  email: "Email",
  phone: "Phone",
  choice: "One of several options",
};

/** What can be edited in each question of a form. */
export const questionFields = {
  label: { label: "Question", required: true, rule: { kind: "text", maxLength: LIMITS.label, trim: true } },
  kind: {
    label: "Type of answer",
    required: true,
    rule: { kind: "select", options: Object.entries(answers).map(([value, label]) => ({ value, label })) },
  },
  options: { label: "Options", required: true, rule: { kind: "text", maxLength: LIMITS.option, trim: true } },
} satisfies Record<string, FieldDefinition>;

export const definitionOf = (manifest: Manifest, { type, version }: Block) =>
  manifest.blocks.find((known) => known.type === type && known.version === version);

/** Where a field is edited in the panel. */
export type Tab = "content" | "style";

export const tabOf = ({ rule }: FieldDefinition): Tab => (rule.kind === "select" && rule.style ? "style" : "content");

/** The words of a text, with or without format. A draft may not have it yet. */
export const textOf = (value: unknown) => (value ? plainText(value as RichText) : "");

/** What a formatted text has, for the summaries: there, two texts with the same words must look different. */
function describeFormat(value: RichText, colors: readonly SelectOption[] = []): string {
  if (typeof value === "string") return "";
  const notes = value.level ? [`heading ${value.level}`] : [];
  for (const { text, bold, italic, underline, strike, color, link } of runsOf(value)) {
    const marks = [
      bold && "bold",
      italic && "italic",
      underline && "underline",
      strike && "strikethrough",
      color && `the color ${colors.find(({ value }) => value === color)?.label ?? color}`,
      link && `link to ${link}`,
    ].filter(Boolean);
    if (marks.length) notes.push(`“${text.trim()}” in ${marks.join(", ")}`.replace(" in link", " as a link"));
  }
  return notes.length ? ` (${notes.join("; ")})` : "";
}

type Definitions = Record<string, FieldDefinition>;

/** The text that best tells it apart from another one alike. */
function mainText(fields: Definitions, props: Record<string, unknown>) {
  const texts = Object.entries(fields).filter(([, { rule }]) => rule.kind === "text");
  const [main] = texts.find(([, { required }]) => required) ?? texts[0] ?? [];
  return main ? textOf(props[main]) : "";
}

/** Always the same one, so that nothing seems to have changed. */
const NO_COLUMNS: Column[] = [];

/** The columns of a section, if it has them. */
export function rowOf(manifest: Manifest, block: Block) {
  for (const [field, { rule }] of Object.entries(definitionOf(manifest, block)?.fields ?? {})) {
    if (rule.kind === "columns")
      return { field, definitions: rule.pieces, columns: (block.props[field] ?? NO_COLUMNS) as Column[] };
  }
}
export type Row = NonNullable<ReturnType<typeof rowOf>>;

export function describePiece(definitions: readonly PieceDefinition[], piece: Piece) {
  const definition = definitions.find(({ type }) => type === piece.type);
  const summary = definition ? mainText(definition.fields, piece.props) : "";
  return { definition, label: definition?.label ?? piece.type, summary };
}

/** Name of the block type and what tells it apart from another one alike. */
export function describeBlock(manifest: Manifest, block: Block) {
  const known = definitionOf(manifest, block);
  const row = rowOf(manifest, block);
  const inside = row?.columns.flatMap(({ pieces }) => pieces.map((piece) => describePiece(row.definitions, piece)));
  const summary = mainText(known?.fields ?? {}, block.props) || inside?.find(({ summary }) => summary)?.summary;
  return { label: known?.label ?? block.type, summary: summary ?? "" };
}

/** The field at that path, also inside the items of a list, and what it holds. */
function fieldAt(
  fields: Definitions | undefined,
  values: Record<string, unknown> | undefined,
  [name = "", index, ...inner]: string[],
): { definition?: FieldDefinition; value: unknown } {
  const definition = fields?.[name];
  const value = values?.[name];
  if (definition?.rule.kind !== "list" || !inner.length) return { definition, value };
  return fieldAt(definition.rule.fields, (value as Record<string, unknown>[] | undefined)?.[Number(index)], inner);
}

/** The tab with the field that holds that path. */
const tabAt = (fields: Definitions | undefined, [name = ""]: string[]) => {
  const field = fields?.[name];
  return field && tabOf(field);
};

interface Located {
  /** From the section. */
  path: string;
  /** Without it, the site has no such field. */
  definition?: FieldDefinition;
  value: unknown;
  tab?: Tab;
  /** The one it belongs to, inside a column. */
  piece?: Piece;
  /** Of `@es.title`. The rest is of the original. */
  language?: string;
}

/**
 * Finds a field from its path, `columns.0.pieces.1.props.text`, or from what the page calls
 * it, `pc_x.text`. Only with the first part, a whole piece.
 */
export function locate(manifest: Manifest, block: Block, place: string): Located {
  const { path: field, language } = splitField(place);
  const row = rowOf(manifest, block);
  const [first = "", ...rest] = field.split(".");
  const byPath = first === row?.field && rest[1] === "pieces";
  const id = byPath ? row?.columns[Number(rest[0])]?.pieces[Number(rest[2])]?.id : first;
  const found = row && id ? findPiece(row.columns, id) : undefined;
  if (!row || !found) {
    const fields = definitionOf(manifest, block)?.fields;
    const parts = field.split(".");
    return { language, path: field, tab: tabAt(fields, parts), ...fieldAt(fields, block.props, parts) };
  }
  const { column, index, piece } = found;
  const inner = byPath ? rest.slice(4) : rest;
  const { definition } = describePiece(row.definitions, piece);
  return {
    language,
    piece,
    path: [row.field, column, "pieces", index, "props", ...inner].join("."),
    tab: tabAt(definition?.fields, inner),
    ...fieldAt(definition?.fields, piece.props, inner),
  };
}

/** Says at a glance what a section is made of: questions, a list, an image or only text. */
export function iconOf(manifest: Manifest, block: Block): LucideIcon {
  if (isEntryBlock(manifest, block)) return FileText;
  const kinds = Object.values(definitionOf(manifest, block)?.fields ?? {}).map(({ rule }) => rule.kind);
  if (kinds.includes("entries")) return GalleryVerticalEnd;
  if (kinds.includes("questions")) return ClipboardList;
  if (kinds.includes("columns")) return Columns3;
  if (kinds.includes("list")) return LayoutList;
  return kinds.includes("media") ? Image : AlignLeft;
}

export function pieceIcon({ fields }: PieceDefinition): LucideIcon {
  const rules = Object.values(fields)
    .filter((field) => tabOf(field) === "content")
    .map(({ rule }) => rule);
  const has = (kind: Rule["kind"]) => rules.some((rule) => rule.kind === kind);
  if (!rules.length) return Minus;
  if (has("video")) return SquarePlay;
  if (has("media")) return rules.some((rule) => rule.kind === "text" && rule.format) ? Quote : Image;
  const list = rules.find((rule) => rule.kind === "list");
  if (list) {
    const inside = Object.values(list.fields);
    if (inside.some(({ rule }) => rule.kind === "media")) return Images;
    return inside.length > 1 ? ListCollapse : List;
  }
  if (has("link")) return rules.length > 2 ? PanelTop : SquareMousePointer;
  return rules.some((rule) => rule.kind === "text" && rule.format?.levels.length) ? Heading : Type;
}

/** `items.0.priceMinor` is "Products 1, Price", and in a column, "Columns 2, Text, Size". */
export function describeField(manifest: Manifest, block: Block, field: string) {
  const { path, language } = splitField(field);
  const described = describeOriginal(manifest, block, path);
  return { ...described, label: described.label + inLanguage(language) };
}

/** So that what changes in each language is told apart. */
const inLanguage = (language?: string) => (language ? ` (${languageName(language)})` : "");

/** What its speakers call it, or as it is called `where`: `Español`. */
export function languageName(code: string, where = code) {
  const name = new Intl.DisplayNames([where, "en"], { type: "language" }).of(code) ?? code;
  return name[0]!.toLocaleUpperCase(where) + name.slice(1);
}

/** The languages of a site, with who can see them. */
const showLanguages = ([main, ...others]: Language[]) =>
  [main!.label, ...others.map(({ label, visible }) => (visible ? label : `${label} (hidden)`))].join(" · ");

function describeOriginal(manifest: Manifest, block: Block, path: string) {
  const row = rowOf(manifest, block);
  const { piece } = locate(manifest, block, path);
  if (row && piece) {
    const [, column, , , , ...inner] = path.split(".");
    const { label, definition } = describePiece(row.definitions, piece);
    const known = definitionOf(manifest, block)!.fields[row.field]!;
    const inside = labelsOf(definition?.fields, inner.join("."));
    return { ...inside, label: `${known.label} ${Number(column) + 1}, ${label}, ${inside.label}` };
  }
  return labelsOf(definitionOf(manifest, block)?.fields, path);
}

function labelsOf(fields: Definitions | undefined, path: string) {
  let definition: FieldDefinition | undefined;
  const labels: string[] = [];
  for (const key of path.split(".")) {
    if (/^\d+$/.test(key)) {
      labels.push(`${labels.pop()} ${Number(key) + 1}`);
      continue;
    }
    definition = fields?.[key];
    labels.push(definition?.label ?? key);
    const rule: Rule | undefined = definition?.rule;
    fields = rule?.kind === "list" ? rule.fields : rule?.kind === "questions" ? questionFields : undefined;
  }
  return { label: labels.join(", "), definition };
}

/** What the site menu calls it; if it is not there, its title for search engines. An entry has its own name. */
export function pageName(document: Document, page: Page, manifest: Manifest) {
  if (page.collection) return entryTitle(manifest, page) || page.path;
  const link = document.globals.navigation.find(({ pageId }) => pageId === page.id);
  return link?.label || page.seo.title || page.path;
}

/** How many sections of the page stay in front: the one with the data of an entry. */
export const fixedSections = (manifest: Manifest, { blocks }: Page) =>
  blocks[0] && isEntryBlock(manifest, blocks[0]) ? 1 : 0;

/** What does not belong to a section, with the names used by `summarize` and the errors. */
export const pageLabels: Record<string, string> = {
  theme: "Theme",
  name: "Site name",
  navigation: "Menu",
  footer: "Footer",
  redirects: "Previous addresses",
  languages: "Languages",
  order: "Order of the entries",
  path: "Address",
  layout: "Layout",
  hidden: "Draft",
  title: "Title",
  description: "Description for search engines",
  index: "Shown in search engines",
};

/** The same, also for `@es.title`. */
export function describePageField(field: string) {
  const { path, language } = splitField(field);
  return (pageLabels[path] ?? path) + inLanguage(language);
}

export const AREA_NAMES: Record<Area, string> = { header: "Header", footer: "Footer" };

/** Name and options of what changes in the whole site: `footer` or `style.palette`. */
export function describeSiteField(manifest: Manifest, field: string) {
  const style = field.startsWith("style.") ? field.slice("style.".length) : "";
  const definition = manifest.style?.[style];
  const label = definition?.label ?? describePageField(field);
  // Both have a background, for example.
  const { area } = areaOf(style);
  return { label: area ? `${AREA_NAMES[area]}, ${label.toLowerCase()}` : label, definition };
}

/** From the smallest to the largest, if they are all sizes. The first one declared is not: it is the usual one. */
export function sizesIn(options: SelectOption[]) {
  const size = ({ label }: SelectOption) => SIZES.indexOf(label);
  return options.every((option) => size(option) >= 0) ? options.toSorted((a, b) => size(a) - size(b)) : undefined;
}

/** What a style is without choosing anything. */
export const firstOption = (rule: Rule) => (rule.kind === "select" ? rule.options[0]?.value : undefined);

/** Without the document, the previous addresses do not say where they lead. */
export function showSiteValue(place: string, value: unknown, document: Document, manifest: Manifest): unknown {
  const { pages, globals, redirects } = document;
  const { path: field, language } = splitField(place);
  if (field === "languages") return showLanguages(value as Language[]);
  if (field === "order") {
    const named = (id: string) =>
      pages.filter((page) => page.id === id).map((page) => pageName(document, page, manifest));
    return (value as string[]).flatMap(named).join(" · ");
  }
  const pathOf = (id: string) => pages.find((page) => page.id === id)?.path ?? "no page";
  if (field === "navigation") {
    const shown = globals.navigation.map(({ pageId, label, href, translations }) => {
      const name = (language && translations?.[language]) || label;
      const draft = pages.some((page) => page.id === pageId && page.hidden);
      return href ? `${name} (${href})` : draft ? `${name} (draft)` : name;
    });
    return shown.join(" · ") || "(empty)";
  }
  if (field === "redirects")
    return redirects.map(({ from, pageId }) => `${from} leads to ${pathOf(pageId)}`).join(" · ") || "(none)";
  return value;
}

export type KnownAssets = ReadonlyMap<string, Asset>;

/** The images a value uses, also inside a list. */
export function mediaIds(value: unknown, definition?: FieldDefinition): string[] {
  const rule = definition?.rule;
  if (rule?.kind === "media") return typeof value === "string" && value ? [value] : [];
  if (rule?.kind === "columns" && Array.isArray(value)) {
    const inside = ({ type, props }: Piece) =>
      Object.entries(rule.pieces.find((known) => known.type === type)?.fields ?? {}).flatMap(([name, child]) =>
        mediaIds(props[name], child),
      );
    return (value as Column[]).flatMap(({ pieces }) => pieces.flatMap(inside));
  }
  if (rule?.kind !== "list" || !Array.isArray(value)) return [];
  return value.flatMap((item) => Object.entries(rule.fields).flatMap(([name, child]) => mediaIds(item[name], child)));
}

/** Readable value, with the names and decimals of the editor. */
export function showValue(value: unknown, definition?: FieldDefinition, assets: KnownAssets = new Map()): string {
  const rule = definition?.rule;
  if (value === undefined && rule?.kind === "select" && rule.style) return rule.options[0]?.label ?? "(empty)";
  if (value === undefined && rule?.kind === "entries") return "All";
  if (value === undefined || value === "") return "(empty)";
  if (rule?.kind === "text" && rule.format) {
    return `${textOf(value) || "(empty)"}${describeFormat(value as RichText, rule.format.colors)}`;
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (rule?.kind === "integer" && typeof value === "number") return formatDecimal(value, rule.decimals);
  if (rule?.kind === "select") return rule.options.find((option) => option.value === value)?.label ?? String(value);
  if (rule?.kind === "date") return formatDate(String(value), "en") || String(value);
  if (rule?.kind === "media") return assets.get(String(value))?.name ?? "An image";
  if (rule?.kind === "list" && Array.isArray(value)) {
    const item = (values: Record<string, unknown>) =>
      Object.entries(rule.fields)
        .map(([name, child]) => showValue(values[name], child, assets))
        .join(", ");
    return value.map(item).join(" · ") || "(empty)";
  }
  if (rule?.kind === "questions" && Array.isArray(value)) {
    const question = ({ label, kind, required, options }: Question) => {
      const answer = kind === "choice" ? options.join(", ") || answers.choice : answers[kind];
      return `${label || "(no text)"} (${answer}${required ? "; required" : ""})`;
    };
    return value.map(question).join(" · ") || "(empty)";
  }
  if (rule?.kind === "columns" && Array.isArray(value)) {
    const inside = (piece: Piece) => {
      const { label, definition } = describePiece(rule.pieces, piece);
      const values = Object.entries(definition?.fields ?? {}).map(([name, child]) =>
        showValue(piece.props[name], child, assets),
      );
      return `${label}: ${[...values, ...(piece.visible ? [] : ["hidden"])].join(", ")}`;
    };
    return (value as Column[])
      .map(({ span, pieces }) => `[${percent(span)}%] ${pieces.map(inside).join("; ") || "(empty)"}`)
      .join(" ");
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** What can be written as a link. */
export const LINK_HINT = "/page, https://…, email or phone";

export function explainIssue(code: Issue["code"], rule?: Rule): string {
  switch (code) {
    case "required":
      return "Fill it in to be able to publish.";
    case "too_long":
      return rule?.kind === "text" ? `Use ${rule.maxLength} characters at most.` : "It is too long.";
    case "too_many_items":
      return rule?.kind === "list" || rule?.kind === "questions"
        ? `It accepts ${rule.maxItems} at most.`
        : "There are too many.";
    case "out_of_range":
      if (rule?.kind === "entries") return `It must be between 1 and ${MAX_ENTRIES}.`;
      return rule?.kind === "integer"
        ? `It must be between ${formatDecimal(rule.min, rule.decimals)} and ${formatDecimal(rule.max, rule.decimals)}.`
        : "It is out of range.";
    case "invalid_link":
      if (rule?.kind === "video") return "Paste the address of a YouTube or Vimeo video.";
      return "Write a page, such as /tastings, a section, such as #coffees, a web address, an email or a phone.";
    case "broken_link":
      return "It leads to a page or section that does not exist or is hidden.";
    case "invalid_anchor":
      return "Use only lowercase letters without accents, numbers and hyphens, such as mountain-coffees.";
    case "duplicate_anchor":
      return "Another section of this page uses the same name.";
    case "invalid_option":
      return "Choose one of the options.";
    case "invalid_path":
      return "Use letters without accents, numbers and hyphens, such as /tastings or /offers/summer.";
    case "reserved_path":
      return "The system uses that address. Choose another one.";
    case "duplicate_path":
      return "Another page already uses that address.";
    case "missing_page":
      return "It leads to a page that does not exist.";
    case "missing_media":
      return "That image is no longer in the library.";
    default:
      return rule?.kind === "date" ? "Choose a day of the calendar." : "This value is not valid.";
  }
}

/** What is said in that language at a path of the section. */
export function wordsAt(block: Block, path: string, language: string) {
  let value: unknown = block.props;
  for (const key of fieldIn(path, language).split(".")) value = (value as Record<string, unknown> | undefined)?.[key];
  return value;
}
