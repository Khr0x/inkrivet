import type { Manifest } from "@inkrivet/client/studio";
import { type Column, MIN_SPAN, PARTS, type Piece } from "@inkrivet/sdk/schema";
import { emptyItem, newColumns } from "./fields.ts";
import { newId } from "./id.ts";

type Rule = Manifest["blocks"][number]["fields"][string]["rule"];
export type PieceDefinition = Extract<Rule, { kind: "columns" }>["pieces"][number];

/** Between two pieces: `index` is the one it would push down. */
export interface Spot {
  column: number;
  index: number;
}

/** The widths offered at once. Others are reached by dragging. */
export const ARRANGEMENTS: readonly (readonly number[])[] = [[12], [6, 6], [4, 4, 4], [3, 3, 3, 3], [4, 8], [8, 4]];

export const newPiece = ({ type, fields }: PieceDefinition): Piece => ({
  id: newId("pc_"),
  type,
  visible: true,
  props: emptyItem(fields),
});

export function findPiece(columns: readonly Column[], id: string): (Spot & { piece: Piece }) | undefined {
  for (const [column, { pieces }] of columns.entries()) {
    const index = pieces.findIndex((piece) => piece.id === id);
    if (index >= 0) return { column, index, piece: pieces[index]! };
  }
}

/** Nothing is lost: what was in the columns that go away ends up in the last one left. */
export function arrange(columns: Column[], spans: readonly number[]): Column[] {
  const extra = columns.slice(spans.length).flatMap(({ pieces }) => pieces);
  const next = newColumns(spans).map((column, i) => (columns[i] ? { ...columns[i], span: column.span } : column));
  return extra.length ? next.with(-1, { ...next.at(-1)!, pieces: [...next.at(-1)!.pieces, ...extra] }) : next;
}

/** Gives a column that width, at the expense of the next one; the last one, of the previous. */
export function resize(columns: Column[], index: number, span: number): Column[] {
  const [column, other] = [columns[index], columns[index + 1] ?? columns[index - 1]];
  if (!column || !other) return columns;
  const both = column.span + other.span;
  const next = Math.min(Math.max(span, MIN_SPAN), both - MIN_SPAN);
  if (next === column.span) return columns;
  return columns.map((each) =>
    each === column ? { ...each, span: next } : each === other ? { ...each, span: both - next } : each,
  );
}

export const percent = (span: number) => Math.round((span / PARTS) * 100);

const change = (columns: Column[], index: number, edit: (pieces: Piece[]) => Piece[]) =>
  columns.map((column, i) => (i === index ? { ...column, pieces: edit(column.pieces) } : column));

export const insertPiece = (columns: Column[], { column, index }: Spot, piece: Piece): Column[] =>
  change(columns, column, (pieces) => pieces.toSpliced(index, 0, piece));

export function removePiece(columns: Column[], id: string): Column[] {
  const found = findPiece(columns, id);
  return found ? change(columns, found.column, (pieces) => pieces.toSpliced(found.index, 1)) : columns;
}

/** `to` is counted with the piece still in its place. */
export function movePiece(columns: Column[], id: string, to: Spot): Column[] {
  const found = findPiece(columns, id);
  if (!found) return columns;
  const past = found.column === to.column && to.index > found.index;
  const index = past ? to.index - 1 : to.index;
  if (found.column === to.column && found.index === index) return columns;
  return insertPiece(removePiece(columns, id), { column: to.column, index }, found.piece);
}

/** One place up or down. From the end of a column it goes on to the next one, and back. */
export function shiftPiece(columns: Column[], id: string, by: -1 | 1): Column[] {
  const found = findPiece(columns, id);
  if (!found) return columns;
  const { column, index } = found;
  const inside = index + by >= 0 && index + by < columns[column]!.pieces.length;
  if (inside) return movePiece(columns, id, { column, index: by > 0 ? index + 2 : index - 1 });
  const other = columns[column + by];
  return other ? movePiece(columns, id, { column: column + by, index: by > 0 ? 0 : other.pieces.length }) : columns;
}

/** The copy goes right below. */
export function duplicatePiece(columns: Column[], id: string): { columns: Column[]; copy?: Piece } {
  const found = findPiece(columns, id);
  if (!found) return { columns };
  const copy = { ...found.piece, id: newId("pc_") };
  return { columns: insertPiece(columns, { column: found.column, index: found.index + 1 }, copy), copy };
}

export function togglePiece(columns: Column[], id: string): Column[] {
  const found = findPiece(columns, id);
  if (!found) return columns;
  return change(columns, found.column, (pieces) =>
    pieces.with(found.index, { ...found.piece, visible: !found.piece.visible }),
  );
}
