import type { Piece } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import { FieldDescription } from "@inkrivet/ui/components/field";
import { ChevronLeft, Ellipsis, Minus } from "lucide-react";
import { type Row, type Tab, describePiece, pieceIcon } from "./describe.ts";
import { FieldTabs } from "./field-tabs.tsx";
import type { FormContext } from "./fields.tsx";
import { IconButton } from "./icon-button.tsx";
import { type PieceActions, PieceMenu } from "./piece-actions.tsx";

interface PieceFormProps {
  /** Name of its section. */
  section: string;
  onBack: () => void;
  row: Row;
  piece: Piece;
  /** Where its fields are, up to the dot. */
  prefix: string;
  actions: PieceActions;
  context: FormContext;
  tab: Tab;
  onTab: (tab: Tab) => void;
}

/** What is edited of something inside a column. */
export function PieceForm({ section, onBack, row, piece, prefix, actions, context, tab, onTab }: PieceFormProps) {
  const { definition, label } = describePiece(row.definitions, piece);
  const Icon = definition ? pieceIcon(definition) : Minus;
  return (
    <form onSubmit={(event) => event.preventDefault()} className="grid gap-5 p-4 pb-16">
      <div className="grid gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-mt-1.5 -ml-2 justify-self-start gap-1 px-2 text-muted-foreground"
          onClick={onBack}
        >
          <ChevronLeft /> <span className="sr-only">Back to </span>
          {section}
        </Button>
        <div className="flex items-center justify-between gap-2">
          <h1
            tabIndex={-1}
            className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight outline-none"
          >
            <Icon aria-hidden className="size-4.5 shrink-0" />
            <span className="truncate">{label}</span>
          </h1>
          <PieceMenu piece={piece} actions={actions}>
            <IconButton label={`Actions for this ${label.toLowerCase()}`} className="-my-1">
              <Ellipsis />
            </IconButton>
          </PieceMenu>
        </div>
        {!piece.visible && (
          <div className="flex items-center justify-between gap-3">
            <FieldDescription>It is hidden: it does not show on the site.</FieldDescription>
            <Button type="button" variant="outline" size="sm" onClick={() => actions.toggle(piece)}>
              Show
            </Button>
          </div>
        )}
      </div>
      {!definition && <p>This was made with another version of the site and cannot be edited here.</p>}
      {definition && (
        <FieldTabs
          fields={definition.fields}
          values={piece.props}
          prefix={prefix}
          context={context}
          tab={tab}
          onTab={onTab}
        />
      )}
    </form>
  );
}
