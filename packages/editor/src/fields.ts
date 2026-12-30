import type { Issue } from "@inkrivet/client/studio";
import type { Column, Field, Fields, Question, RichText } from "@inkrivet/sdk/schema";
import { fieldSchema, isLink, plainText, runsOf } from "@inkrivet/sdk/schema";
import { newId } from "./id.ts";

/**
 * What the field lacks to be published, with Rust's codes. It is an immediate warning: the
 * server has the last word.
 */
export function problem(field: Field, value: unknown): Issue["code"] | undefined {
  const { rule, required } = field;
  if (rule.kind === "list" || rule.kind === "questions") {
    const length = Array.isArray(value) ? value.length : 0;
    // Each item reports its own.
    if (required && length === 0) return "required";
    return length > rule.maxItems ? "too_many_items" : undefined;
  }
  if (rule.kind === "columns") {
    const columns = Array.isArray(value) ? (value as Column[]) : [];
    return required && !columns.some(({ pieces }) => pieces.length) ? "required" : undefined;
  }
  // A site can add optional fields to what is already in use.
  if (value === undefined && !required && rule.kind !== "select") return undefined;
  if (fieldSchema(field).safeParse(value).success) return undefined;
  const formatted = rule.kind === "text" && !!rule.format && value !== null && typeof value === "object";
  const text = formatted ? plainText(value as RichText) : value;
  if (text === undefined || text === null || (typeof text === "string" && !text.trim())) return "required";
  switch (rule.kind) {
    case "text": {
      const links = formatted ? runsOf(value as RichText).map(({ link }) => link) : [];
      if (links.some((link) => link !== undefined && !isLink(link))) return "invalid_link";
      return [...String(text).trim()].length > rule.maxLength ? "too_long" : "invalid_option";
    }
    case "integer":
    case "entries":
      return Number.isInteger(value) ? "out_of_range" : "invalid_type";
    case "select":
      return "invalid_option";
    case "link":
    case "video":
      return "invalid_link";
    case "anchor":
      return "invalid_anchor";
    case "media":
      return "invalid_id";
    case "date":
      return "invalid_type";
  }
}

/** New item of a list. Numbers are left unset: a 0 would pass for a price, and a listing without one shows everything. */
export function emptyItem(fields: Fields): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [name, { rule }] of Object.entries(fields)) {
    if (rule.kind === "select") values[name] = rule.options[0]?.value;
    else if (rule.kind === "list") values[name] = [];
    else if (rule.kind === "questions") values[name] = rule.start.map((question) => ({ id: newId("q_"), ...question }));
    // Two halves: with a single one, it would not be clear what the section is for.
    else if (rule.kind === "columns") values[name] = newColumns([6, 6]);
    else if (rule.kind !== "integer" && rule.kind !== "entries") values[name] = "";
  }
  return values;
}

/** Empty ones, with those widths. */
export const newColumns = (spans: readonly number[]): Column[] =>
  spans.map((span) => ({ id: newId("col_"), span, pieces: [] }));

export const newQuestion = (): Question => ({ id: newId("q_"), kind: "text", label: "", required: false, options: [] });

/** One option per line, with no empty or repeated ones. */
export const parseOptions = (text: string): string[] => [
  ...new Set(
    text
      .split("\n")
      .map((line) => line.replace(/\p{Cc}/gu, " ").trim())
      .filter(Boolean),
  ),
];

/** Seconds as players show them: `1:30`. */
export function formatTime(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
}

/** From `1:30`, `1:02:03` or only seconds. `undefined` if it is not a time. */
export function parseTime(text: string): number | undefined {
  if (!/^\d{1,5}(?::[0-5]?\d){0,2}$/.test(text.trim())) return undefined;
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/** `19500` with two decimals is `195.00`. */
export function formatDecimal(value: number, decimals = 0): string {
  const digits = String(Math.abs(value)).padStart(decimals + 1, "0");
  const split = digits.length - decimals;
  const text = decimals ? `${digits.slice(0, split)}.${digits.slice(split)}` : digits;
  return value < 0 ? `-${text}` : text;
}

/**
 * The opposite, without going through binary decimals. Accepts well-placed thousands
 * separators; `undefined` if the text is ambiguous, such as `195,50`.
 */
export function parseDecimal(text: string, decimals = 0): number | undefined {
  const match = text.trim().match(/^(-?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d*))?$/);
  if (!match) return undefined;
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > decimals) return undefined;
  const value = Number(whole!.replaceAll(",", "") + fraction.padEnd(decimals, "0"));
  if (!Number.isSafeInteger(value)) return undefined;
  return sign && value ? -value : value;
}
