import { percent, resize } from "@inkrivet/editor";
import { type Column, MIN_SPAN, type Piece } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import { cn } from "cn";
import { Copy, EyeOff, GripVertical, Plus, Trash2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import type { Sheet } from "./canvas.tsx";
import { type Row, describePiece } from "./describe.ts";
import { IconButton } from "./icon-button.tsx";
import { AddPiece, type PieceActions } from "./piece-actions.tsx";
import { useCancel } from "./use-cancel.ts";
import { spanAt, spotAt, useRow } from "./use-row.ts";

const [BAR_HEIGHT, BAR_WIDTH, GAP] = [38, 174, 8];
/** What the pointer has to move to drag instead of pressing. */
const SLACK = 6;

interface RowToolsProps {
  sheet: Sheet;
  blockId: string;
  row: Row;
  /** The open piece. */
  piece?: Piece;
  /** Its text is being written: its bar leaves room for the format one. */
  writing: boolean;
  actions: PieceActions;
  open: (piece: Piece) => void;
  /** Starts dragging: whatever was being written is over. */
  onDrag: () => void;
  /** Something is being dragged: the page must not be loaded again halfway through. */
  onBusy: (busy: boolean) => void;
}

interface Drag {
  piece: Piece;
  /** In pixels of the page. */
  x: number;
  y: number;
}

/** Over the canvas, on the columns of the selected section. */
export function RowTools({ sheet, blockId, row, piece, writing, actions, open, onDrag, onBusy }: RowToolsProps) {
  const { view, x, y, scale } = sheet;
  /** While a border is being dragged. */
  const [draft, setDraft] = useState<{ index: number; columns: Column[] }>();
  const [drag, setDrag] = useState<Drag>();
  const columns = draft?.columns ?? row.columns;
  const measures = useRow(view, blockId, columns);
  const target = drag && measures && spotAt(measures, columns, drag);

  function drop() {
    setDrag(undefined);
    if (!drag || !target) return;
    actions.move(drag.piece.id, target.spot);
    if (drag.piece.id !== piece?.id) open(drag.piece);
  }
  const busy = !!(drag || draft);
  useEffect(() => {
    if (!busy) return;
    onBusy(true);
    return () => onBusy(false);
  }, [busy, onBusy]);
  useCancel(view, busy, () => {
    setDrag(undefined);
    setDraft(undefined);
  });
  useScroll(sheet, drag?.y);
  usePageDrag(view, blockId, {
    onStart(id, at) {
      const piece = columns.flatMap(({ pieces }) => pieces).find((piece) => piece.id === id);
      if (!piece) return;
      onDrag();
      setDrag({ piece, ...at });
    },
    onMove: (at) => setDrag((drag) => drag && { ...drag, ...at }),
    onEnd: drop,
  });
  const dragged = drag?.piece.id;
  useEffect(() => {
    const element = dragged && view.querySelector<HTMLElement>(`[data-cms-piece="${CSS.escape(dragged)}"]`);
    if (!element) return;
    element.style.opacity = "0.35";
    return () => {
      element.style.opacity = "";
    };
  }, [view, dragged]);

  if (!measures || measures.columns.length !== columns.length) return null;
  const [left, top] = [(px: number) => x + px * scale, (px: number) => y + px * scale];
  const { top: first, bottom: last } = sheet.sight;
  const inSight = (at: number, size = 0) => at >= first && at + size <= last;

  /** From the panel to the page. While it is being loaded again, it has no place. */
  function toPage(event: PointerEvent) {
    const frame = view.defaultView?.frameElement?.getBoundingClientRect();
    return frame && { x: (event.clientX - frame.left) / scale, y: (event.clientY - frame.top) / scale };
  }

  const grip = (piece: Piece) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      const at = toPage(event);
      if (!at) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      onDrag();
      setDrag({ piece, ...at });
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (drag) setDrag({ ...drag, ...toPage(event) });
    },
    onPointerUp: drop,
    onPointerCancel: () => setDrag(undefined),
    onKeyDown(event: KeyboardEvent) {
      const by = ({ ArrowUp: -1, ArrowDown: 1 } as const)[event.key];
      if (!by) return;
      event.preventDefault();
      actions.shift(piece.id, by);
    },
  });

  const border = (index: number) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDraft({ index, columns: row.columns });
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const at = draft && toPage(event);
      if (!at) return;
      setDraft({ index, columns: resize(draft.columns, index, spanAt(measures, columns, index, at.x)) });
    },
    onPointerUp() {
      if (draft) actions.resize(index, columns[index]!.span);
      setDraft(undefined);
    },
    onPointerCancel: () => setDraft(undefined),
    onKeyDown(event: KeyboardEvent) {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by) return;
      event.preventDefault();
      actions.resize(index, columns[index]!.span + by);
    },
  });

  const box = piece && measures.pieces.get(piece.id);
  // Above there is no room for the format bar: it goes below too.
  const pushed = writing && box && top(box.top) < 62 ? 54 : 0;
  const barTop = box && Math.min(top(box.bottom) + GAP + pushed, last - BAR_HEIGHT - GAP);
  const current = piece && columns.findIndex(({ pieces }) => pieces.includes(piece));
  return (
    <div role="group" aria-label="Columns" className={cn(draft && "cursor-col-resize")}>
      {!drag &&
        columns.map(({ id, pieces }, i) => {
          const rect = measures.columns[i]!;
          const ends = pieces.flatMap(({ id }) => measures.pieces.get(id)?.bottom ?? []);
          // The bar of the open piece already has one.
          if (draft || (i === current && box)) return null;
          const at = top(ends.length ? Math.max(...ends) : (rect.top + rect.bottom) / 2);
          const middle = ends.length ? at + 18 : at;
          if (!inSight(middle - 12, 24)) return null;
          return (
            <AddPiece
              key={id}
              definitions={row.definitions}
              onChoose={(definition) => actions.add(definition, { column: i, index: pieces.length })}
            >
              <Button
                variant="outline"
                size={ends.length ? "icon-xs" : "sm"}
                aria-label={`Add to column ${i + 1}`}
                title={`Add to column ${i + 1}`}
                className="absolute -translate-1/2 rounded-full bg-card shadow-md"
                style={{ left: left((rect.left + rect.right) / 2), top: middle }}
              >
                <Plus /> {!ends.length && "Add"}
              </Button>
            </AddPiece>
          );
        })}

      {measures.wide &&
        !drag &&
        columns.slice(0, -1).map(({ id, span }, i) => {
          const [rect, next] = [measures.columns[i]!, measures.columns[i + 1]!];
          const [from, to] = [Math.max(first, top(rect.top)), Math.min(last, top(rect.bottom))];
          if (to - from < 24) return null;
          const active = draft?.index === i;
          return (
            <div
              key={id}
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={`Width of column ${i + 1}`}
              aria-valuenow={percent(span)}
              aria-valuemin={percent(MIN_SPAN)}
              aria-valuemax={percent(span + columns[i + 1]!.span - MIN_SPAN)}
              aria-valuetext={`${percent(span)}%`}
              className="group absolute flex w-4 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              style={{ left: left((rect.right + next.left) / 2), top: from, height: to - from }}
              {...border(i)}
            >
              <span
                className={cn(
                  "absolute inset-y-0 w-0.5 bg-primary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
                  active && "opacity-100",
                )}
              />
              <span className="relative h-7 max-h-full w-[3px] rounded-full bg-primary shadow-sm ring-1 ring-card" />
              {active && (
                <span className="absolute top-2 rounded-md bg-foreground px-2 py-1 text-xs font-medium whitespace-nowrap text-background tabular-nums shadow-md">
                  {percent(span)}% · {percent(columns[i + 1]!.span)}%
                </span>
              )}
            </div>
          );
        })}

      {piece && box && barTop !== undefined && current !== undefined && !draft && top(box.bottom) > first && (
        <div
          role="group"
          aria-label={`This ${describePiece(row.definitions, piece).label.toLowerCase()}`}
          data-piece-tools
          className={cn("absolute flex rounded-lg border bg-card p-0.5 shadow-md", drag && "opacity-0")}
          style={{ top: barTop, left: `max(8px, min(${left(box.left)}px, 100% - ${BAR_WIDTH + 8}px))` }}
        >
          <IconButton
            size="icon-sm"
            label="Drag, or move with the arrows"
            className="cursor-grab touch-none"
            {...grip(piece)}
          >
            <GripVertical />
          </IconButton>
          <AddPiece
            definitions={row.definitions}
            onChoose={(definition) =>
              actions.add(definition, { column: current, index: columns[current]!.pieces.indexOf(piece) + 1 })
            }
          >
            <Button variant="ghost" size="icon-sm" aria-label="Add below" title="Add below">
              <Plus />
            </Button>
          </AddPiece>
          <IconButton size="icon-sm" label="Duplicate" onClick={() => actions.duplicate(piece.id)}>
            <Copy />
          </IconButton>
          <IconButton size="icon-sm" label="Hide" onClick={() => actions.toggle(piece)}>
            <EyeOff />
          </IconButton>
          <IconButton size="icon-sm" label="Remove" onClick={() => actions.remove(piece)}>
            <Trash2 />
          </IconButton>
        </div>
      )}

      {target && inSight(top(target.line.top)) && (
        <div
          data-drop
          className="pointer-events-none absolute h-1 -translate-y-1/2 rounded-full bg-primary"
          style={{
            top: top(target.line.top),
            left: left(target.line.left),
            width: (target.line.right - target.line.left) * scale,
          }}
        />
      )}
      {drag && (
        <div
          className="pointer-events-none absolute z-20 rounded-md bg-foreground px-2.5 py-1.5 text-sm font-medium text-background shadow-lg"
          style={{ left: left(drag.x) + 12, top: top(drag.y) + 12 }}
        >
          {describePiece(row.definitions, drag.piece).label}
        </div>
      )}
    </div>
  );
}

/** Dragging near the top or the bottom of what is in sight, the page moves along. */
function useScroll({ view, y, scale, sight }: Sheet, at?: number) {
  const [first, last] = [(sight.top - y) / scale, (sight.bottom - y) / scale];
  const step = at === undefined ? 0 : at < first + 50 ? -10 : at > last - 50 ? 10 : 0;
  useEffect(() => {
    if (!step) return;
    const timer = setInterval(() => view.defaultView?.scrollBy({ top: step, behavior: "instant" }), 16);
    return () => clearInterval(timer);
  }, [view, step]);
}

interface PageDrag {
  onStart: (id: string, at: { x: number; y: number }) => void;
  onMove: (at: { x: number; y: number }) => void;
  onEnd: () => void;
}

/** Dragging a piece from the page itself, without its handle. Not with a finger, which scrolls. */
function usePageDrag(view: Document, blockId: string, on: PageDrag) {
  const pressed = useRef<{ element: HTMLElement; x: number; y: number; started: boolean }>(undefined);
  useEffect(() => {
    function onDown(event: globalThis.PointerEvent) {
      const target = event.target as Element;
      const element = target.closest<HTMLElement>("[data-cms-piece]");
      const inside = element?.closest<HTMLElement>("[data-cms-block]")?.dataset.cmsBlock === blockId;
      if (!element || !inside || event.button !== 0 || event.pointerType === "touch") return;
      // There it would select words.
      if (target.closest("[contenteditable]")) return;
      pressed.current = { element, x: event.clientX, y: event.clientY, started: false };
    }
    function onMove(event: globalThis.PointerEvent) {
      const start = pressed.current;
      if (!start) return;
      const at = { x: event.clientX, y: event.clientY };
      if (start.started) return on.onMove(at);
      if (Math.hypot(at.x - start.x, at.y - start.y) < SLACK) return;
      start.started = true;
      start.element.setPointerCapture(event.pointerId);
      on.onStart(start.element.dataset.cmsPiece!, at);
    }
    function onUp() {
      const start = pressed.current;
      pressed.current = undefined;
      if (!start?.started) return;
      // Letting go also counts as pressing, and it was not.
      const ignore = (event: Event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      view.addEventListener("click", ignore, { capture: true, once: true });
      setTimeout(() => view.removeEventListener("click", ignore, { capture: true }));
      on.onEnd();
    }
    // The browser's own, of images and links.
    const onDragStart = (event: Event) => event.preventDefault();
    view.addEventListener("pointerdown", onDown);
    view.addEventListener("pointermove", onMove);
    view.addEventListener("pointerup", onUp);
    view.addEventListener("dragstart", onDragStart);
    return () => {
      view.removeEventListener("pointerdown", onDown);
      view.removeEventListener("pointermove", onMove);
      view.removeEventListener("pointerup", onUp);
      view.removeEventListener("dragstart", onDragStart);
    };
  });
}
