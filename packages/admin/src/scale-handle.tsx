import { cn } from "cn";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useState } from "react";
import { type Scale, nearest } from "./look.ts";
import { useCancel } from "./use-cancel.ts";

interface ScaleHandleProps {
  view: Document;
  scale: Scale;
  /** The size it would have after moving the pointer that much, in pixels of the panel. */
  sizeAt: (from: number, moved: { x: number; y: number }) => number;
  /** Shows it on the page while dragging, without choosing it yet. */
  onTry: (value: string) => void;
  onChoose: (value: string) => void;
  /** It is being dragged: the page must not be loaded again halfway through. */
  onBusy: (busy: boolean) => void;
  horizontal?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children: ReactNode;
}

/** What is dragged, or moved with the arrows, to go from one size to another among those of the site. */
export function ScaleHandle({
  view,
  scale,
  sizeAt,
  onTry,
  onChoose,
  onBusy,
  horizontal = false,
  className,
  style,
  children,
}: ScaleHandleProps) {
  /** As it was when it was picked up: the page changes under the pointer. */
  const [drag, setDrag] = useState<{ x: number; y: number; scale: Scale; value: string }>();
  const { label, steps, current } = drag?.scale ?? scale;
  const chosen = steps[current]!;
  const shown = steps.find(({ value }) => value === drag?.value) ?? chosen;

  /** With what it measures now, which depends on the width of the page. */
  const named = `${shown.label} (${Math.round(shown.size)} px)`;

  const busy = !!drag;
  useEffect(() => {
    if (!busy) return;
    onBusy(true);
    return () => onBusy(false);
  }, [busy, onBusy]);

  // If the page was already being loaded again, the new one does not have it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only for another page
  useEffect(() => {
    if (drag) onTry(drag.value);
  }, [view]);

  function cancel() {
    setDrag(undefined);
    onTry(chosen.value);
  }
  useCancel(view, busy, cancel);

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-valuemin={0}
      aria-valuemax={steps.length - 1}
      aria-valuenow={steps.indexOf(shown)}
      aria-valuetext={named}
      title={drag ? undefined : `${label}: ${named}. Drag to change it`}
      data-dragging={busy || undefined}
      className={cn("touch-none outline-none data-dragging:z-20", className)}
      style={style}
      // Whatever has the focus keeps it, such as the text being written.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ x: event.clientX, y: event.clientY, scale, value: chosen.value });
      }}
      onPointerMove={(event: PointerEvent<HTMLElement>) => {
        if (!drag) return;
        const size = sizeAt(chosen.size, { x: event.clientX - drag.x, y: event.clientY - drag.y });
        const { value } = nearest(drag.scale, size);
        if (value === drag.value) return;
        onTry(value);
        setDrag({ ...drag, value });
      }}
      onPointerUp={() => {
        if (!drag) return;
        setDrag(undefined);
        if (drag.value !== chosen.value) onChoose(drag.value);
      }}
      onPointerCancel={() => drag && cancel()}
      onKeyDown={(event: KeyboardEvent) => {
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
        if (!by || drag) return;
        event.preventDefault();
        const next = steps[current + by];
        if (next) onChoose(next.value);
      }}
    >
      {children}
      {drag && (
        <span className="pointer-events-none absolute top-1/2 left-1/2 z-20 mt-4 -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-xs font-medium whitespace-nowrap text-background shadow-md">
          {label}: {named}
        </span>
      )}
    </div>
  );
}
