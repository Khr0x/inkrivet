import { Button } from "@inkrivet/ui/components/button";
import { Separator } from "@inkrivet/ui/components/separator";
import { Hand, Maximize, Minus, Plus } from "lucide-react";
import { IconButton } from "./icon-button.tsx";
import type { Board } from "./use-board.ts";

interface BoardToolsProps {
  board: Board;
  /** Dragging moves the page instead of touching it. */
  grabbing: boolean;
  onGrabbing: (grabbing: boolean) => void;
}

/** Everything the wheel and the trackpad do, with buttons. */
export function BoardTools({ board, grabbing, onGrabbing }: BoardToolsProps) {
  const percent = `${Math.round(board.scale * 100)}%`;
  return (
    <div
      role="group"
      aria-label="Zoom"
      data-keep-writing
      className="absolute right-4 bottom-3 flex cursor-default items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-md"
    >
      <IconButton
        label="Move the canvas (or hold Space)"
        aria-pressed={grabbing}
        className="aria-pressed:bg-selected aria-pressed:shadow-selected"
        onClick={() => onGrabbing(!grabbing)}
      >
        <Hand />
      </IconButton>
      <Separator orientation="vertical" className="mx-0.5 h-5!" />
      {/* Not `disabled`: keyboard users would lose the focus on reaching the end. */}
      <IconButton
        label="Zoom out"
        aria-disabled={!board.canZoomOut}
        className="aria-disabled:opacity-40"
        onClick={board.zoomOut}
      >
        <Minus />
      </IconButton>
      <Button
        variant="ghost"
        className="w-14 px-0 tabular-nums"
        aria-label={`${percent}, zoom to 100%`}
        title="Zoom to 100%"
        onClick={() => board.zoom(() => 1)}
      >
        {percent}
      </Button>
      <IconButton
        label="Zoom in"
        aria-disabled={!board.canZoomIn}
        className="aria-disabled:opacity-40"
        onClick={board.zoomIn}
      >
        <Plus />
      </IconButton>
      <Separator orientation="vertical" className="mx-0.5 h-5!" />
      <IconButton
        label="Fit to the canvas"
        aria-disabled={board.isFitted}
        className="aria-disabled:opacity-40"
        onClick={board.fit}
      >
        <Maximize />
      </IconButton>
    </div>
  );
}
