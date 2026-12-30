import { cn } from "cn";
import { useCallback, useLayoutEffect, useState } from "react";
import type { Sheet } from "./canvas.tsx";
import { type Look, type Owner, type Scale, lookKey, scalesOf, selectorOf, tryOn } from "./look.ts";
import { ScaleHandle } from "./scale-handle.tsx";

const EDGES = ["top", "bottom", "left", "right"] as const;
type Edge = (typeof EDGES)[number];
type Spaces = Partial<Record<Edge, Scale>>;

const PADDING = { top: "paddingTop", bottom: "paddingBottom", left: "paddingLeft", right: "paddingRight" } as const;
/** From the border to the middle of the handle, at least: right on it are the buttons to add a section. */
const INSET = 22;

interface SpaceToolsProps {
  sheet: Sheet;
  look: Look;
  onBusy: (busy: boolean) => void;
}

/** Over the canvas, on the space that what is selected leaves around its content, and how wide it is. */
export function SpaceTools({ sheet, look, onBusy }: SpaceToolsProps) {
  const { view, x, y, scale } = sheet;
  const [dragging, setDragging] = useState(false);
  const found = useSpaces(view, look, dragging);
  const onDrag = useCallback(
    (busy: boolean) => {
      setDragging(busy);
      onBusy(busy);
    },
    [onBusy],
  );
  if (!found) return null;
  const { rect, spaces, width, align } = found;
  const [top, bottom] = [y + rect.top * scale, y + rect.bottom * scale];
  const [left, right] = [x + rect.left * scale, x + rect.right * scale];
  const { top: first, bottom: last } = sheet.sight;
  /** Of what is selected, what is in sight of its sides. */
  const [from, to] = [Math.max(first, top), Math.min(last, bottom)];
  const low = bottom - top < INSET * 3;

  const corner = align === "right" ? left : right;
  const edges = EDGES.map((edge) => {
    const space = spaces[edge];
    if (!space) return null;
    const across = edge === "left" || edge === "right";
    // With little height both would be one over the other.
    if (edge === "top" && low && spaces.bottom?.name === space.name) return null;
    const size = space.steps[space.current]!.size * scale;
    const area = {
      top: { top, left, width: right - left, height: size },
      bottom: { top: bottom - size, left, width: right - left, height: size },
      left: { top, left, width: size, height: bottom - top },
      right: { top, left: right - size, width: size, height: bottom - top },
    }[edge];
    const at = {
      top: { left: (left + right) / 2, top: top + Math.max(size - 12, INSET) },
      // At the border that moves along with the pointer.
      bottom: { left: (left + right) / 2, top: bottom - INSET },
      left: { left: left + Math.max(size - 12, INSET / 2), top: (from + to) / 2 },
      right: { left: right - Math.max(size - 12, INSET / 2), top: (from + to) / 2 },
    }[edge];
    if (at.top < first + 8 || at.top > last - 8 || (across && to - from < 60)) return null;
    const [clipped, end] = [Math.max(area.top, first), Math.min(area.top + area.height, last)];
    return (
      <div key={edge} data-space={edge} className="group/space">
        {end > clipped && (
          <div
            className="pointer-events-none absolute bg-primary/20 opacity-0 transition-opacity group-focus-within/space:opacity-100 group-hover/space:opacity-100"
            style={{ ...area, top: clipped, height: end - clipped }}
          />
        )}
        <ScaleHandle
          view={view}
          scale={space}
          horizontal={across}
          sizeAt={(from, moved) => {
            const by = across ? moved.x : moved.y;
            return from + (edge === "right" ? -by : by) / scale;
          }}
          onTry={(value) => tryOn(view, look.owner, space.name, value)}
          onChoose={(value) => look.onChoose(space.name, value)}
          onBusy={onDrag}
          className={cn(
            "group absolute flex -translate-1/2 items-center justify-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50",
            across ? "h-12 w-4 cursor-ew-resize" : "h-4 w-12 cursor-ns-resize",
          )}
          style={at}
        >
          <span
            className={cn("rounded-full bg-primary shadow-sm ring-1 ring-card", across ? "h-7 w-[3px]" : "h-[3px] w-7")}
          />
        </ScaleHandle>
      </div>
    );
  });
  return (
    <>
      {edges}
      {width && to - from > 24 && (
        <ScaleHandle
          view={view}
          scale={width}
          horizontal
          // In the middle, it grows on both sides.
          sizeAt={(from, { x }) => from + (x * (align === "right" ? -1 : align === "center" ? 2 : 1)) / scale}
          onTry={(value) => tryOn(view, look.owner, width.name, value)}
          onChoose={(value) => look.onChoose(width.name, value)}
          onBusy={onDrag}
          className={cn(
            "absolute flex size-5 -translate-1/2 items-center justify-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50",
            align === "right" ? "cursor-nesw-resize" : "cursor-nwse-resize",
          )}
          // Something tall is not all in sight.
          style={{ left: corner, top: Math.min(bottom, last - 12) }}
        >
          <span className="size-2.5 rounded-full border-2 border-primary bg-card shadow-sm" />
        </ScaleHandle>
      )}
    </>
  );
}

/** The one on the page. What is inside a column is drawn within a box of the panel's. */
function boxOf(view: Document, owner: Owner) {
  const element = view.querySelector(selectorOf(owner));
  const inside = "pieceId" in owner && !!owner.pieceId;
  return { element, inside, box: inside ? element?.firstElementChild : element };
}

function measure(view: Document, { owner, fields, values }: Look) {
  const { element, inside, box } = boxOf(view, owner);
  if (!element || !box) return undefined;
  const computed = view.defaultView!.getComputedStyle(box);
  // How wide something is, inside its column: a section always takes the whole page.
  const read = () => [
    ...EDGES.map((edge) => Number.parseFloat(computed[PADDING[edge]])),
    inside ? box.getBoundingClientRect().width : 0,
  ];
  const all = scalesOf(element, fields, values, box, read);
  const [found, width] = [all.slice(0, EDGES.length), all[EDGES.length]];
  // The space inside something small is the same on every side: one handle is enough.
  const only = inside ? found.findIndex(Boolean) : -1;
  const spaces: Spaces = {};
  for (const [i, edge] of EDGES.entries()) if (only < 0 || only === i) spaces[edge] = found[i];
  return { rect: box.getBoundingClientRect(), spaces, width, align: computed.textAlign };
}

/** Where it is, and which styles decide the space at each side. */
function useSpaces(view: Document, look: Look, dragging: boolean) {
  const [found, setFound] = useState<ReturnType<typeof measure>>();
  const selector = selectorOf(look.owner);
  const key = lookKey(look);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `selector` and `key` say what `look` has
  useLayoutEffect(() => {
    const { element, box } = boxOf(view, look.owner);
    // A page that is being loaded again no longer has a window, and the next one is on its way.
    const move = () =>
      box && view.defaultView && setFound((found) => found && { ...found, rect: box.getBoundingClientRect() });
    const update = () => view.defaultView && setFound(measure(view, look));
    if (!dragging) update();
    const observer = new ResizeObserver(dragging ? move : update);
    observer.observe(view.body);
    if (element) observer.observe(element);
    view.addEventListener("scroll", move, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", move);
    };
  }, [view, selector, key, dragging]);
  return found;
}
