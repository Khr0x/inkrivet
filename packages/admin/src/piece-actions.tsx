import type { Editor, PieceDefinition, Spot } from "@inkrivet/editor";
import {
  arrange,
  duplicatePiece,
  findPiece,
  insertPiece,
  movePiece,
  newPiece,
  percent,
  removePiece,
  resize,
  shiftPiece,
  togglePiece,
} from "@inkrivet/editor";
import type { Column, Piece } from "@inkrivet/sdk/schema";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { type Row, describePiece, pieceIcon } from "./describe.ts";
import type { Focus } from "./use-focus.ts";
import type { Undo } from "./use-undo.ts";

export type PieceActions = ReturnType<typeof pieceCommands>;

interface PieceContext {
  editor: Editor;
  place: { pageId: string; blockId: string };
  row: Row;
  /** The open one. */
  open?: Piece;
  undo: Undo;
  focus: Focus;
  /** Without `field`, the section. */
  show: (target: { pageId: string; blockId: string; field?: string }) => void;
  announce: (text: string) => void;
}

/** What can be done with the columns of a section and what is inside them. */
export function pieceCommands({ editor, place, row, open, undo, focus, show, announce }: PieceContext) {
  const { field, columns, definitions } = row;
  const labelOf = (piece: Piece) => describePiece(definitions, piece).label;

  /** `id` is the piece to show when undoing it. Returns whether there was something to change. */
  function change(next: Column[], id = field) {
    if (next === columns) return false;
    editor.change({ ...place, field: id }, { op: "field.set", ...place, field, value: next });
    return true;
  }
  function moved(next: Column[], id: string) {
    if (!change(next, id)) return;
    const { column, index, piece } = findPiece(next, id)!;
    announce(`${labelOf(piece)}, column ${column + 1}, position ${index + 1} of ${next[column]!.pieces.length}`);
  }

  return {
    add(definition: PieceDefinition, spot: Spot) {
      const piece = newPiece(definition);
      change(insertPiece(columns, spot, piece), piece.id);
      show({ ...place, field: `${piece.id}.${Object.keys(definition.fields)[0]}` });
    },
    /** `to` is counted with the piece still in its place. */
    move: (id: string, to: Spot) => moved(movePiece(columns, id, to), id),
    shift: (id: string, by: -1 | 1) => moved(shiftPiece(columns, id, by), id),
    /** Whether it can still go that way. */
    canShift: (id: string, by: -1 | 1) => shiftPiece(columns, id, by) !== columns,
    duplicate(id: string) {
      const { columns: next, copy } = duplicatePiece(columns, id);
      if (!copy) return;
      change(next, copy.id);
      show({ ...place, field: copy.id });
      undo.untilNextChange(
        toast.success(`Duplicated “${labelOf(copy)}”`, { description: "You are editing the copy." }),
      );
    },
    toggle(piece: Piece) {
      change(togglePiece(columns, piece.id), piece.id);
      announce(`${labelOf(piece)}, ${piece.visible ? "hidden" : "visible"}`);
      // The canvas controls go away with it.
      if (document.activeElement?.closest("[data-piece-tools]")) focus.heading();
    },
    remove(piece: Piece) {
      change(removePiece(columns, piece.id), piece.id);
      if (piece.id === open?.id) show(place);
      else focus.heading();
      undo.untilNextChange(toast(`Removed “${labelOf(piece)}”`, { action: undo.action }));
    },
    arrange(spans: readonly number[]) {
      if (change(arrange(columns, spans))) announce(`${spans.length} ${spans.length === 1 ? "column" : "columns"}`);
    },
    resize(column: number, span: number) {
      const next = resize(columns, column, span);
      if (change(next)) announce(`Column ${column + 1}, ${percent(next[column]!.span)}% wide`);
    },
  };
}

interface AddPieceProps {
  definitions: readonly PieceDefinition[];
  onChoose: (definition: PieceDefinition) => void;
  /** The button that opens it. */
  children: ReactNode;
}

/** What can go in a column. */
export const AddPiece = ({ definitions, onChoose, children }: AddPieceProps) => (
  <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
    <DropdownMenuContent align="center" className="min-w-40" onCloseAutoFocus={keepFocus}>
      {definitions.map((definition) => {
        const Icon = pieceIcon(definition);
        return (
          <DropdownMenuItem key={definition.type} onSelect={() => onChoose(definition)}>
            <Icon /> {definition.label}
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuContent>
  </DropdownMenu>
);

/** The action may have taken the focus elsewhere. */
function keepFocus(event: Event) {
  if (document.activeElement !== document.body) event.preventDefault();
}

export function PieceMenu({ piece, actions, children }: { piece: Piece; actions: PieceActions; children: ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={keepFocus}>
        <DropdownMenuItem disabled={!actions.canShift(piece.id, -1)} onSelect={() => actions.shift(piece.id, -1)}>
          <ArrowUp /> Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!actions.canShift(piece.id, 1)} onSelect={() => actions.shift(piece.id, 1)}>
          <ArrowDown /> Move down
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => actions.duplicate(piece.id)}>
          <Copy /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.toggle(piece)}>
          {piece.visible ? <EyeOff /> : <Eye />} {piece.visible ? "Hide" : "Show"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(piece)}>
          <Trash2 /> Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
