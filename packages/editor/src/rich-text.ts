import { type Level, type RichText, type Run, isLink, plainText, runsOf } from "@inkrivet/sdk/schema";

/** What a stretch of text can have. `link: undefined` removes it. */
export type Marks = Omit<Run, "text">;

/** Positions in the text, in the units of JavaScript strings. */
export interface Range {
  from: number;
  to: number;
}

/** Those a stretch either has or does not. */
const FLAGS = ["bold", "italic", "underline", "strike"] as const;
export type Flag = (typeof FLAGS)[number];
const VALUES = ["color", "link"] as const;

const sameMarks = (a: Run, b: Run) =>
  FLAGS.every((name) => !a[name] === !b[name]) && VALUES.every((name) => (a[name] || "") === (b[name] || ""));

/** There is a single way to store each text: without empty or split runs, and without format if it has none. */
function pack(runs: readonly Run[], level?: Level): RichText {
  const packed: Run[] = [];
  for (const { text, ...marks } of runs) {
    if (!text) continue;
    const run: Run = { text };
    for (const name of FLAGS) if (marks[name]) run[name] = true;
    for (const name of VALUES) if (marks[name]) run[name] = marks[name];
    const last = packed.at(-1);
    if (last && sameMarks(last, run)) last.text += text;
    else packed.push(run);
  }
  const isPlain = packed.every((run) => sameMarks(run, { text: "" }));
  if (isPlain && !level) return packed.map(({ text }) => text).join("");
  return { ...(level && { level }), runs: packed };
}

const levelOf = (value: RichText) => (typeof value === "string" ? undefined : value.level);

function slice(runs: readonly Run[], from: number, to: number): Run[] {
  let start = 0;
  return runs.flatMap((run) => {
    const text = run.text.slice(Math.max(0, from - start), Math.max(0, to - start));
    start += run.text.length;
    return text ? [{ ...run, text }] : [];
  });
}

/** The first level is the one the component already uses: it is not stored. */
export const setLevel = (value: RichText, level: Level, [usual]: readonly Level[]): RichText =>
  pack(runsOf(value), level === usual ? undefined : level);

export function mark(value: RichText, { from, to }: Range, marks: Marks): RichText {
  const runs = runsOf(value);
  const changed = slice(runs, from, to).map((run) => ({ ...run, ...marks }));
  return pack([...slice(runs, 0, from), ...changed, ...slice(runs, to, Infinity)], levelOf(value));
}

/** What the whole stretch has in common. */
export function marksAt(value: RichText, { from, to }: Range): Marks {
  const runs = slice(runsOf(value), from, to);
  const [first] = runs;
  if (!first) return {};
  const marks: Marks = {};
  for (const name of FLAGS) marks[name] = runs.every((run) => run[name]);
  for (const name of VALUES) marks[name] = runs.every((run) => run[name] === first[name]) ? first[name] : undefined;
  return marks;
}

/** Only the words, without links either. */
export const unformat = (value: RichText, range: Range): RichText =>
  mark(value, range, Object.fromEntries([...FLAGS, ...VALUES].map((name) => [name, undefined])));

/** The link the cursor is in, from start to end. */
export function linkAround(value: RichText, position: number): Range | undefined {
  const links: (Range & { link?: string })[] = [];
  let from = 0;
  for (const { text, link } of runsOf(value)) {
    const to = from + text.length;
    const last = links.at(-1);
    // The same link continues when only its bold or italics change.
    if (last && last.link === link) last.to = to;
    else links.push({ from, to, link });
    from = to;
  }
  const found = links.find(({ from, to, link }) => link && from <= position && position <= to);
  return found && { from: found.from, to: found.to };
}

/**
 * The text was rewritten by hand: what did not change keeps its format, and what is new takes
 * that of its surroundings. `cursor` says where the writing ended, in case it is ambiguous.
 */
export function retype(value: RichText, text: string, cursor = text.length): RichText {
  const old = plainText(value);
  if (old === text) return value;
  const shortest = Math.min(old.length, text.length);
  let end = 0;
  while (end < Math.min(shortest, text.length - cursor) && old.at(-1 - end) === text.at(-1 - end)) end++;
  let start = 0;
  while (start < shortest - end && old[start] === text[start]) start++;
  while (end < shortest - start && old.at(-1 - end) === text.at(-1 - end)) end++;

  const runs = runsOf(value);
  const added = text.slice(start, text.length - end);
  const replaced = slice(runs, start, old.length - end)[0];
  const before = slice(runs, start - 1, start)[0];
  const after = slice(runs, old.length - end, old.length - end + 1)[0];
  const { text: _, ...marks } = replaced ?? before ?? after ?? { text: "" };
  // Writing after a link does not make it longer.
  if (!replaced && marks.link !== after?.link) delete marks.link;
  return pack(
    [...slice(runs, 0, start), { text: added, ...marks }, ...slice(runs, old.length - end, Infinity)],
    levelOf(value),
  );
}

/** What someone writes or pastes as an address, or `undefined` if it leads nowhere. */
export function toLink(input: string): string | undefined {
  const text = input.trim();
  if (/^[/#]/.test(text)) return isLink(text) ? text : undefined;
  // The way people write a phone: its signs are not part of the address.
  const phone = text.replace(/^tel:/i, "");
  if (/^\+?[\d\s().-]+$/.test(phone)) {
    const href = `tel:${phone.replace(/[^+\d]/g, "")}`;
    return isLink(href) ? href : undefined;
  }
  let address = text;
  if (/^[^\s/:@]+@[^\s/:@]+$/.test(text)) address = `mailto:${text}`;
  else if (!/^[a-z][a-z0-9+-]*:/i.test(text)) {
    if (!/^[^\s/.]+(?:\.[^\s/.]+)+(?:[/?#]|$)/.test(text)) return undefined;
    address = `https://${text}`;
  }
  // It also translates accents and spaces to what an address allows.
  const href = URL.canParse(address) ? new URL(address).href : "";
  return isLink(href) ? href : undefined;
}
