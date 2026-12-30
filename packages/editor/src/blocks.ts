import type { Manifest } from "@inkrivet/client/studio";
import type { Column, Fields, Formatted, Piece } from "@inkrivet/sdk/schema";
import type { Block } from "./document.ts";
import { emptyItem } from "./fields.ts";
import { newId } from "./id.ts";

type Definition = Manifest["blocks"][number];

export const newBlock = ({ type, version, fields }: Definition): Block => ({
  id: newId("blk_"),
  type,
  version,
  visible: true,
  props: startingItem(fields),
});

/** With something in each list that has to have it: an empty one does not show what the section is for. */
function startingItem(fields: Fields): Props {
  const props = emptyItem(fields);
  for (const [name, { rule, required }] of Object.entries(fields))
    if (rule.kind === "list" && required && !isGallery(rule.fields)) props[name] = [startingItem(rule.fields)];
  return props;
}

/** Its images are chosen all at once. */
const isGallery = (fields: Fields) => Object.values(fields).some(({ rule }) => rule.kind === "media");

/**
 * Copy with another identity, to go next to `siblings`. Two sections of a page cannot share
 * an anchor: those already taken change, and the copy's links to itself change with them.
 */
export function copyBlock(block: Block, { fields }: Definition, siblings: Block[], manifest: Manifest): Block {
  const taken = new Set<string>();
  for (const sibling of siblings) {
    const known = manifest.blocks.find(({ type, version }) => type === sibling.type && version === sibling.version);
    visit(known?.fields ?? {}, sibling.props, "anchor", (anchor) => {
      taken.add(anchor);
      return anchor;
    });
  }
  const renamed = new Map<string, string>();
  const unlinked = visit(fields, block.props, "anchor", (anchor) => {
    const next = taken.has(anchor) ? freeAnchor(anchor, taken) : anchor;
    taken.add(next);
    renamed.set(`#${anchor}`, `#${next}`);
    return next;
  });
  const props = visit(fields, unlinked, "link", (href) => renamed.get(href) ?? href);
  return { ...block, id: newId("blk_"), props };
}

function freeAnchor(anchor: string, taken: ReadonlySet<string>) {
  // The copy of `coffees-2` is `coffees-3`.
  const base = anchor.replace(/-\d$/, "");
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

type Props = Block["props"];

/** Copy of `props` with the texts of that kind changed, also inside lists, columns and formatted texts. */
export function visit(fields: Fields, props: Props, kind: "anchor" | "link", change: (value: string) => string): Props {
  const copy = { ...props };
  // The same fields, in other languages.
  for (const [name, words] of Object.entries(props)) {
    if (name.startsWith("@")) copy[name] = visit(fields, words as Props, kind, change);
  }
  for (const [name, { rule }] of Object.entries(fields)) {
    const value = props[name];
    if (rule.kind === kind && typeof value === "string" && value) copy[name] = change(value);
    else if (kind === "link" && rule.kind === "text" && value !== null && typeof value === "object") {
      const { runs, ...rest } = value as Formatted;
      copy[name] = { ...rest, runs: runs.map((run) => (run.link ? { ...run, link: change(run.link) } : run)) };
    } else if (rule.kind === "list" && Array.isArray(value)) {
      copy[name] = value.map((item: Props) => visit(rule.fields, item, kind, change));
    } else if (rule.kind === "columns" && Array.isArray(value)) {
      const inside = (piece: Piece) => {
        const known = rule.pieces.find(({ type }) => type === piece.type);
        return known ? { ...piece, props: visit(known.fields, piece.props, kind, change) } : piece;
      };
      copy[name] = value.map((column: Column) => ({ ...column, pieces: column.pieces.map(inside) }));
    }
  }
  return copy;
}
