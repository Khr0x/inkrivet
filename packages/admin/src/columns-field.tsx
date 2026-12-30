import { ARRANGEMENTS, percent } from "@inkrivet/editor";
import type { Column, Piece } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "@inkrivet/ui/components/field";
import { ToggleGroup, ToggleGroupItem } from "@inkrivet/ui/components/toggle-group";
import { cn } from "cn";
import { Ellipsis, EyeOff, Minus, Plus } from "lucide-react";
import { type Row, describePiece, pieceIcon } from "./describe.ts";
import { IconButton } from "./icon-button.tsx";
import { Wrong } from "./labeled-field.tsx";
import { AddPiece, type PieceActions, PieceMenu } from "./piece-actions.tsx";

const NAMES = ["One column", "Two equal", "Three equal", "Four equal", "Narrow and wide", "Wide and narrow"];

/** What the form needs to edit columns, apart from their value. */
export interface ColumnsContext {
  definitions: Row["definitions"];
  actions: PieceActions;
  open: (piece: Piece) => void;
}

interface ColumnsFieldProps extends ColumnsContext {
  path: string;
  label: string;
  columns: readonly Column[];
  error?: string;
  notice?: string;
  /** Whether the server rejected something under that path. */
  wrong: (path: string) => boolean;
}

/** How many columns, how wide, and what is inside each one. */
export function ColumnsField({
  path,
  label,
  columns,
  error,
  notice,
  wrong,
  definitions,
  actions,
  open,
}: ColumnsFieldProps) {
  const spans = columns.map(({ span }) => span).join();
  return (
    <FieldSet data-field={path} className="min-w-0 gap-4">
      <FieldLegend variant="label" className="mb-1.5">
        {label}
      </FieldLegend>
      <ToggleGroup
        type="single"
        spacing={1}
        aria-label="Arrangement"
        value={spans}
        onValueChange={(next) => next && actions.arrange(next.split(",").map(Number))}
        className="grid w-full grid-cols-3 rounded-md border border-input p-1"
      >
        {ARRANGEMENTS.map((spans, i) => (
          <ToggleGroupItem
            key={spans.join()}
            value={spans.join()}
            aria-label={NAMES[i]}
            title={NAMES[i]}
            className="h-9 min-w-0 gap-0.5 rounded-sm px-2.5 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=on]:bg-selected data-[state=on]:text-selected-foreground data-[state=on]:shadow-selected"
          >
            {spans.map((span, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: they are only drawn
              <span key={i} className="h-4 rounded-[2px] border border-current" style={{ flex: span }} />
            ))}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {error ? <FieldError>{error}</FieldError> : notice && <FieldDescription>{notice}</FieldDescription>}
      {columns.map(({ id, span, pieces }, i) => (
        <div
          key={id}
          role="group"
          aria-label={`Column ${i + 1}`}
          className="grid min-w-0 gap-1 rounded-lg border p-2 pt-1"
        >
          <div className="flex items-center gap-0.5 pl-1 text-sm">
            <span className="mr-auto font-medium">Column {i + 1}</span>
            {columns.length > 1 && (
              <>
                <IconButton label={`Make column ${i + 1} narrower`} onClick={() => actions.resize(i, span - 1)}>
                  <Minus />
                </IconButton>
                <span className="w-9 text-center text-muted-foreground tabular-nums">{percent(span)}%</span>
                <IconButton label={`Make column ${i + 1} wider`} onClick={() => actions.resize(i, span + 1)}>
                  <Plus />
                </IconButton>
              </>
            )}
          </div>
          {pieces.length > 0 && (
            <ul aria-label={`Inside column ${i + 1}`} className="grid min-w-0 gap-0.5">
              {pieces.map((piece, j) => (
                <PieceRow
                  key={piece.id}
                  piece={piece}
                  definitions={definitions}
                  actions={actions}
                  open={open}
                  wrong={wrong(`${path}.${i}.pieces.${j}`)}
                />
              ))}
            </ul>
          )}
          <AddPiece
            definitions={definitions}
            onChoose={(definition) => actions.add(definition, { column: i, index: pieces.length })}
          >
            <Button type="button" variant="ghost" className="justify-start gap-2.5 px-2 text-muted-foreground">
              <Plus /> Add <span className="sr-only">to column {i + 1}</span>
            </Button>
          </AddPiece>
        </div>
      ))}
    </FieldSet>
  );
}

interface PieceRowProps extends ColumnsContext {
  piece: Piece;
  wrong: boolean;
}

function PieceRow({ piece, definitions, actions, open, wrong }: PieceRowProps) {
  const { definition, label, summary } = describePiece(definitions, piece);
  const Icon = definition ? pieceIcon(definition) : Minus;
  return (
    <li className="relative flex min-w-0 items-center">
      <Button
        type="button"
        variant="ghost"
        className={cn(
          "min-w-0 flex-1 justify-start gap-2.5 px-2 has-[>svg]:pr-10",
          !piece.visible && "text-muted-foreground",
        )}
        onClick={() => open(piece)}
      >
        <Icon className="text-muted-foreground" />
        <span className="shrink-0">{label}</span>
        <span className="truncate font-normal text-muted-foreground">{summary}</span>
        {!piece.visible && <EyeOff aria-label="Hidden" className="ml-auto" />}
        {wrong && <Wrong />}
      </Button>
      <PieceMenu piece={piece} actions={actions}>
        <IconButton label={`Actions for ${summary ? `${label}, ${summary}` : label}`} className="absolute right-0">
          <Ellipsis />
        </IconButton>
      </PieceMenu>
    </li>
  );
}
