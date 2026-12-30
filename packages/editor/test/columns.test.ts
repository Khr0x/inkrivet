import assert from "node:assert/strict";
import { test } from "node:test";
import type { Column, Fields } from "@inkrivet/sdk/schema";
import { visit } from "../src/blocks.ts";
import {
  arrange,
  duplicatePiece,
  findPiece,
  movePiece,
  removePiece,
  resize,
  shiftPiece,
  togglePiece,
} from "../src/columns.ts";
import { emptyItem, problem } from "../src/fields.ts";

const piece = (id: string) => ({ id: `pc_${id}`, type: "text", visible: true, props: { text: id } });
/** `make("ab", "c")` are two columns, with two pieces and one. */
const make = (...columns: string[]): Column[] =>
  columns.map((ids, i) => ({ id: `col_${i}`, span: 12 / columns.length, pieces: [...ids].map(piece) }));
const show = (columns: Column[]) => columns.map(({ pieces }) => pieces.map(({ id }) => id.slice(3)).join(""));
const spans = (columns: Column[]) => columns.map(({ span }) => span);

test("a piece is dropped between two others, counting itself", () => {
  const columns = make("abc", "d");
  const drop = (id: string, column: number, index: number) => show(movePiece(columns, `pc_${id}`, { column, index }));
  assert.deepEqual(drop("a", 0, 3), ["bca", "d"]);
  assert.deepEqual(drop("c", 0, 0), ["cab", "d"]);
  assert.deepEqual(drop("b", 1, 0), ["ac", "bd"]);
  assert.deepEqual(drop("d", 0, 1), ["adbc", ""]);
  // On either side of itself it does not move, and there is nothing to undo.
  for (const index of [1, 2]) assert.equal(movePiece(columns, "pc_b", { column: 0, index }), columns);
});

test("step by step it goes through every column", () => {
  let columns = make("ab", "", "c");
  const seen = [];
  for (let i = 0; i < 5; i++) {
    columns = shiftPiece(columns, "pc_a", 1);
    seen.push(show(columns).join("|"));
  }
  assert.deepEqual(seen, ["ba||c", "b|a|c", "b||ac", "b||ca", "b||ca"]);
  for (let i = 0; i < 5; i++) columns = shiftPiece(columns, "pc_a", -1);
  assert.deepEqual(show(columns), ["ab", "", "c"]);
});

test("another arrangement keeps what there was", () => {
  const columns = make("a", "b", "c");
  const less = arrange(columns, [4, 8]);
  assert.deepEqual(
    [show(less), spans(less)],
    [
      ["a", "bc"],
      [4, 8],
    ],
  );
  const more = arrange(columns, [3, 3, 3, 3]);
  assert.deepEqual(
    [show(more), spans(more)],
    [
      ["a", "b", "c", ""],
      [3, 3, 3, 3],
    ],
  );
  assert.equal(more[0]!.id, columns[0]!.id);
});

test("a column grows at the expense of its neighbor, up to a limit", () => {
  const columns = make("", "", "");
  assert.deepEqual(spans(resize(columns, 0, 5)), [5, 3, 4]);
  assert.deepEqual(spans(resize(columns, 0, 11)), [6, 2, 4]);
  assert.deepEqual(spans(resize(columns, 1, 0)), [4, 2, 6]);
  assert.deepEqual(spans(resize(columns, 2, 5)), [4, 3, 5], "the last one, of the previous");
  assert.equal(resize(columns, 0, 4), columns);
  assert.deepEqual(spans(resize(make(""), 0, 6)), [12], "alone it takes everything");
});

test("copies, hides and removes", () => {
  const { columns, copy } = duplicatePiece(make("ab"), "pc_a");
  assert.deepEqual(
    columns[0]!.pieces.map(({ props }) => props.text),
    ["a", "a", "b"],
  );
  assert.equal(findPiece(columns, copy!.id)?.index, 1);
  assert.equal(findPiece(togglePiece(columns, "pc_b"), "pc_b")?.piece.visible, false);
  assert.deepEqual(show(removePiece(make("ab"), "pc_a")), ["b"]);
});

test("the links inside also change, and an empty section is not ready", () => {
  const fields: Fields = { text: { label: "Text", required: true, rule: { kind: "link" } } };
  const rule = { kind: "columns", maxItems: 4, pieces: [{ type: "text", label: "Text", fields }] } as const;
  const field = { label: "Columns", required: true, rule };
  const moved = visit({ columns: field }, { columns: make("a", "b") }, "link", (href) => `/${href}`);
  assert.deepEqual(
    (moved.columns as Column[]).map(({ pieces }) => pieces[0]!.props.text),
    ["/a", "/b"],
  );
  const { columns } = emptyItem({ columns: field });
  assert.deepEqual(spans(columns as Column[]), [6, 6]);
  assert.equal(problem(field, columns), "required");
  assert.equal(problem(field, make("a", "")), undefined);
});
