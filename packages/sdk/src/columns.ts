import { type Fields, type ValuesOf, field } from "./fields.ts";

/** How many equal parts a row of columns is divided into, and the fewest a column can take. */
export const PARTS = 12;
export const MIN_SPAN = 2;
export const MAX_COLUMNS = 4;

/** What can go inside a column, such as a text or a button. */
export interface PieceDefinition<F extends Fields = Fields> {
  label: string;
  fields: F;
}

/** As the section stores it. `props` follows the fields of its type. */
export interface Piece<Type extends string = string, Props = Record<string, unknown>> {
  id: string;
  type: Type;
  visible: boolean;
  props: Props;
}

export interface Column<P extends Piece = Piece> {
  id: string;
  /** Out of `PARTS`. Those of a row add up to all of it. */
  span: number;
  pieces: P[];
}

type Pieces = Readonly<Record<string, PieceDefinition>>;
type PieceOf<P extends Pieces> = {
  [Type in keyof P & string]: Piece<Type, ValuesOf<P[Type]["fields"]>>;
}[keyof P & string];

export const definePiece = <const F extends Fields>(piece: PieceDefinition<F>): PieceDefinition<F> => piece;

/**
 * Columns whose content is put together in the panel, rendered with `Columns.astro`. The key
 * of each piece identifies it: changing it leaves stored documents without a component.
 */
export function columns<const P extends Pieces>(options: { label: string; required?: boolean; pieces: P }) {
  const pieces = Object.entries(options.pieces).map(([type, { label, fields }]) => ({ type, label, fields }));
  for (const { type, fields } of pieces) {
    const kind = Object.values(fields).find(({ rule }) => ["columns", "questions", "anchor"].includes(rule.kind));
    if (kind) throw new Error(`piece ${type} cannot have a field of kind ${kind.rule.kind}`);
  }
  return field<Column<PieceOf<P>>[]>(options, { kind: "columns", maxItems: MAX_COLUMNS, pieces });
}
