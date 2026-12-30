import { cn } from "cn";
import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BoardTools } from "./board-tools.tsx";
import { AREAS, type Area } from "@inkrivet/sdk/schema";
import type { Page } from "./describe.ts";
import { type Owner, areaAt, selectorOf } from "./look.ts";
import { onlyWords } from "./page-texts.ts";
import { type Device, useBoard } from "./use-board.ts";

/** Where the selected section is, in canvas pixels. */
export interface Box {
  top: number;
  bottom: number;
  /** The part of the page that is in sight. `right` is measured from the right edge of the canvas. */
  page: { top: number; bottom: number; left: number; right: number };
}

/** With the focus on one of these, Space is theirs. */
const USES_SPACE = "a, button, input, textarea, select, [contenteditable], [role]";

/** Where the page was pressed, in its own pixels. */
export interface Touch {
  x: number;
  y: number;
  /** There are only words there, and they can be written right on the page. */
  words: boolean;
}

/** Where the page is drawn, for what goes over a part of it. */
export interface Sheet {
  view: Document;
  x: number;
  y: number;
  scale: number;
  /** Height of the canvas. */
  height: number;
  /**
   * The part of the page in sight, in canvas pixels. It is not measured on `view`, which has no
   * height from when another page replaces it until that one has loaded: its controls would go away.
   */
  sight: { top: number; bottom: number };
  /** Brings something of the page into view, with room for its controls. */
  reveal: (element: Element) => void;
}

/**
 * Puts an element at the top of the page. `scrollIntoView` would also scroll what is around the
 * page in the panel, and smoothly if the site does: its place could not be known right after.
 */
function scrollTo(element: Element) {
  const top = element.getBoundingClientRect().top;
  element.ownerDocument.defaultView?.scrollBy({ top, behavior: "instant" });
}

interface CanvasProps {
  page: Page;
  name: string;
  /** Requested again when it changes: it shows what the server confirmed. */
  revision: number;
  signedOut: boolean;
  /** A release instead of the draft. */
  release?: number;
  /** Instead of the main one. */
  language?: string;
  /** Without it, uses the available width, as on a phone. */
  device?: Device;
  /** The page is a sheet that can be moved and zoomed, instead of filling the space. */
  loose?: boolean;
  /** Leaves the page as the document says, before the server confirms it. */
  paint?: (view: Document) => void;
  /** A section, the header or the footer. */
  selected?: Owner;
  /** Inside the selected section, what is open of its columns. */
  piece?: string;
  /** Without it the page is only for looking, and links lead to other pages of the draft. */
  onSelect?: (blockId: string, field?: string, at?: Touch) => void;
  /** The header or the footer was pressed. */
  onArea?: (area: Area) => void;
  /** A text is being written on the page, which already shows it: it is requested again when done. */
  writer?: (sheet: Sheet) => ReactNode;
  /** The page must not be loaded again for now. */
  busy?: boolean;
  onLink: (link: URL) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onExpired: () => void;
  /** Controls for what is selected, while it is on the page. */
  tools?: (box: Box, sheet: Sheet) => ReactNode;
  className?: string;
  /** Over the page, for example when it has nothing to show. */
  children?: ReactNode;
}

/**
 * The real page, in its own document. It has the same origin and runs no scripts, so the
 * panel observes it directly, without messages. Use with a `key` that has the page and the language.
 */
export function Canvas({
  page,
  name,
  revision,
  signedOut,
  release,
  language,
  device,
  loose = false,
  paint,
  selected: owner,
  piece,
  busy = false,
  tools,
  writer,
  className,
  children,
  ...on
}: CanvasProps) {
  const query = String(
    new URLSearchParams({ ...(release && { release: String(release) }), ...(language && { language }) }),
  );
  /** Of what is selected, on the page. */
  const selected = owner && selectorOf(owner);
  const area = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<Document>();
  /** Just added, the server does not have it yet: requested again once saved. */
  const [missing, setMissing] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const board = useBoard(size, device, loose);
  const { x, y, scale, width, height } = board;
  const [grabbing, setGrabbing] = useState(false);
  /** Same as `grabbing`, while Space is held. */
  const [holding, setHolding] = useState(false);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      // Hidden it measures zero: the previous value is kept.
      if (width) setSize({ width, height });
    });
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, []);

  const shown = useRef(revision);
  /**
   * How far the page was scrolled when another one replaced it. The browser also puts it back, but
   * it may do so before the styles arrive, which is somewhere else, or smoothly if the site does.
   */
  const place = useRef<number>(undefined);
  const held = !!writer || busy;
  /** Requests the page again if it changed. `loaded` is the last one that finished loading. */
  function refresh(loaded?: Document) {
    if (signedOut || held || shown.current === revision || !loaded) return;
    // Another one is on its way: interrupted halfway it would never be seen. `onLoad` comes back here.
    const current = frame.current?.contentDocument;
    if (current && current !== loaded) return;
    shown.current = revision;
    const window = loaded.defaultView;
    window?.addEventListener("pagehide", () => (place.current = window.scrollY), { once: true });
    // Reloading adds no steps to the history.
    frame.current?.contentWindow?.location.reload();
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the page has loaded, `onLoad` handles what is pending
  useEffect(() => refresh(view), [revision, signedOut, held]);

  function onLoad() {
    const next = frame.current?.contentDocument;
    if (!next) return;
    if (place.current !== undefined) next.defaultView?.scrollTo({ top: place.current, behavior: "instant" });
    place.current = undefined;
    if (next.documentElement.dataset.cmsPreview === "signedOut") {
      // Requested again after signing in.
      shown.current = 0;
      on.onExpired();
    } else {
      refresh(next);
    }
    setMissing(next.documentElement.dataset.cmsPreview === "notFound");
    setView(next);
  }

  useEffect(() => {
    if (!loose) return;
    /** `rest` is what the page can still scroll by itself. */
    function onWheel(event: WheelEvent, at: { x: number; y: number }, rest?: (dy: number) => number) {
      // Some mice count lines instead of pixels.
      const unit = event.deltaMode ? 16 : 1;
      const [dx, dy] = [event.deltaX * unit, event.deltaY * unit];
      // Pinching a trackpad arrives as a wheel with Ctrl.
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        // A notch of a mouse wheel is much longer than a step of the trackpad.
        board.zoom((scale) => scale * Math.exp(-Math.min(Math.max(dy, -25), 25) / 100), at);
      } else if (!rest) {
        event.preventDefault();
        board.pan(-dx, -dy);
      } else {
        board.reveal(dx, rest(dy) > 1 ? 0 : dy);
      }
    }
    function onArea(event: WheelEvent) {
      const { left, top } = area.current!.getBoundingClientRect();
      onWheel(event, { x: event.clientX - left, y: event.clientY - top });
    }
    function onPage(event: WheelEvent) {
      const { scrollTop, scrollHeight, clientHeight } = view!.documentElement;
      const at = { x: x + event.clientX * scale, y: y + event.clientY * scale };
      onWheel(event, at, (dy) => (dy > 0 ? scrollHeight - clientHeight - scrollTop : scrollTop));
    }
    function onSpace(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      const down = event.type === "keydown";
      if (down && (event.target as Element).closest?.(USES_SPACE)) return;
      if (down) event.preventDefault();
      setHolding(down);
    }
    const release = () => setHolding(false);
    const element = area.current!;
    // React listens to the wheel without being able to prevent it.
    element.addEventListener("wheel", onArea, { passive: false });
    view?.addEventListener("wheel", onPage, { passive: false });
    window.addEventListener("blur", release);
    for (const target of [document, view]) {
      target?.addEventListener("keydown", onSpace);
      target?.addEventListener("keyup", onSpace);
    }
    return () => {
      element.removeEventListener("wheel", onArea);
      view?.removeEventListener("wheel", onPage);
      window.removeEventListener("blur", release);
      for (const target of [document, view]) {
        target?.removeEventListener("keydown", onSpace);
        target?.removeEventListener("keyup", onSpace);
      }
    };
  });

  const last = useRef({ x: 0, y: 0 });
  /** On the background, or over the whole page with the hand. */
  const dragging = loose && {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.target !== event.currentTarget || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      last.current = { x: event.clientX, y: event.clientY };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      board.pan(event.clientX - last.current.x, event.clientY - last.current.y);
      last.current = { x: event.clientX, y: event.clientY };
    },
  };

  // Before anything measures the page.
  useLayoutEffect(() => {
    if (view) paint?.(view);
  }, [view, paint]);

  const selecting = !!on.onSelect;
  useEffect(() => {
    if (!view) return;
    /** Selecting text may end outside of it. */
    let writing = false;
    function onPointerDown(event: Event) {
      writing = !!(event.target as Element).closest("[contenteditable]");
    }
    function onClick(event: MouseEvent) {
      // It belongs to another window: `instanceof Element` does not recognize it.
      const target = event.target as Element;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      const block = target.closest<HTMLElement>("[data-cms-block]");
      if (link || on.onSelect) event.preventDefault();
      if (writing) return;
      if (on.onSelect) {
        const piece = target.closest<HTMLElement>("[data-cms-piece]");
        const field = target.closest<HTMLElement>("[data-cms-field]");
        // Outside of its texts, the piece itself, and not the columns it is in.
        const touched = piece && !piece.contains(field) ? piece.dataset.cmsPiece : field?.dataset.cmsField;
        const area = areaAt(target);
        const words = !!field && onlyWords(field);
        if (block) on.onSelect(block.dataset.cmsBlock!, touched, { x: event.clientX, y: event.clientY, words });
        else if (area) on.onArea?.(area);
      } else if (link) {
        const url = new URL(link.href);
        if (url.hash && url.pathname === view!.location.pathname) {
          const target = view!.getElementById(decodeURIComponent(url.hash.slice(1)));
          if (target) scrollTo(target);
        } else {
          on.onLink(url);
        }
      }
    }
    view.addEventListener("pointerdown", onPointerDown);
    view.addEventListener("click", onClick);
    view.addEventListener("keydown", on.onKeyDown);
    return () => {
      view.removeEventListener("pointerdown", onPointerDown);
      view.removeEventListener("click", onClick);
      view.removeEventListener("keydown", on.onKeyDown);
    };
  });

  useEffect(() => {
    if (!view || !selecting) return;
    const style = view.createElement("style");
    const section = selected ?? "[data-cms-none]";
    const all = `:is([data-cms-block], ${AREAS.map((area) => selectorOf({ area })).join()})`;
    // Here the page is touched to edit it: dragging would only leave its text selected.
    style.textContent = `
      body { user-select: none; -webkit-user-select: none; }
      [contenteditable] {
        user-select: text; -webkit-user-select: text; cursor: text; outline: none !important;
        white-space: pre-wrap !important; min-height: 1em;
      }
      ${all} { cursor: pointer; outline-offset: -3px !important; }
      ${all}:hover:not(${section}) { outline: 2px dashed #ff500b !important; }
      ${section} { outline: 3px solid #ff500b !important; }
      [data-cms-missing]:not([contenteditable]) { outline: 1px dashed; outline-offset: 4px; }
      [data-cms-missing]:not([contenteditable]):hover { outline: 2px dashed #ff500b; }
      /* Behind what is being translated, what it says in the main language. */
      [data-cms-block] [contenteditable][aria-placeholder]:empty::before {
        content: attr(aria-placeholder); opacity: 0.5;
      }
      /* What was just added, or has nothing yet, still has to be found. */
      [data-cms-piece] { min-height: 1.5em; outline-offset: 5px !important; }
      [data-cms-piece] [data-cms-field]:empty::before { content: "Write here"; opacity: 0.5; }
      [data-cms-hint]:empty { min-width: 3em; min-height: 1em; }
      [data-cms-hint]:empty::before { content: attr(data-cms-hint); opacity: 0.5; }
      [data-cms-blank] { min-height: 3em; background: rgb(128 128 128 / 0.15); border-radius: 4px; }
      [data-cms-column]:not(:has([data-cms-piece])) { min-height: 7rem; }
      ${section} [data-cms-column] { outline: 1px dashed rgb(128 128 128 / 0.6); outline-offset: 5px; }
      ${section} [data-cms-piece]:hover:not(:has([contenteditable])) { outline: 2px dashed #ff500b !important; }
      ${section} [data-cms-piece="${CSS.escape(piece ?? "")}"] { outline: 2px solid #ff500b !important; }`;
    view.head.append(style);
    return () => style.remove();
  }, [view, selecting, selected, piece]);

  // When a section is chosen in the list, or moved, it comes into view on the canvas.
  const reached = useRef<string>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: moving the board does not bring the section back
  useEffect(() => {
    if (!view || !selected) return;
    const block = view.querySelector(selected);
    const index = [...view.querySelectorAll("[data-cms-block]")].indexOf(block!);
    if (!block || reached.current === `${selected} ${index}`) return;
    reached.current = `${selected} ${index}`;
    const { top, bottom } = block.getBoundingClientRect();
    if (bottom < 80 || top > view.documentElement.clientHeight - 80) scrollTo(block);
    const now = block.getBoundingClientRect();
    board.bring(now.top, now.bottom);
  }, [view, selected]);

  // The same for what is inside its columns, which may be longer than what is in sight.
  const reachedPiece = useRef<string>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: moving the board does not bring it back
  useEffect(() => {
    if (!piece) reachedPiece.current = undefined;
    if (!view || !piece) return;
    const pieces = [...view.querySelectorAll<HTMLElement>("[data-cms-piece]")];
    const index = pieces.findIndex(({ dataset }) => dataset.cmsPiece === piece);
    const element = pieces[index];
    if (!element || reachedPiece.current === `${piece} ${index}`) return;
    reachedPiece.current = `${piece} ${index}`;
    reveal(element);
  }, [view, piece]);

  function reveal(element: Element) {
    const { top, bottom } = element.getBoundingClientRect();
    // Room for its controls, below.
    const below = bottom + 90 - element.ownerDocument.documentElement.clientHeight;
    if (top < 0 || below > 0) {
      const by = Math.min(below > 0 ? below : top - 40, top - 40);
      element.ownerDocument.defaultView?.scrollBy({ top: by, behavior: "instant" });
    }
    const now = element.getBoundingClientRect();
    board.bring(now.top, now.bottom);
  }

  /** In pixels of the page. */
  const [edges, setEdges] = useState<{ top: number; bottom: number }>();
  const tooling = !!tools;
  useEffect(() => {
    const block = tooling && selected && view?.querySelector(selected);
    if (!view || !block) return setEdges(undefined);
    const measure = () => {
      const { top, bottom } = block.getBoundingClientRect();
      setEdges({ top, bottom });
    };
    // Right away: if the tools went away on every reload, the focus would be lost with them.
    measure();
    // What is above may change height, for example when an image arrives.
    const observer = new ResizeObserver(measure);
    observer.observe(view.body);
    observer.observe(block);
    view.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", measure);
    };
  }, [view, selected, tooling]);

  const sight = { top: Math.max(0, y), bottom: Math.min(size.height, y + height * scale) };
  const sheet = view && { view, x, y, scale, height: size.height, sight, reveal };
  // The dots grow with the page up to double, and start again.
  const dots = 20 * 2 ** (Math.log2(scale) % 1);
  return (
    <div
      ref={area}
      data-canvas
      {...dragging}
      className={cn(
        "relative min-w-0 flex-1 overflow-clip",
        loose ? "cursor-grab touch-none select-none active:cursor-grabbing" : "bg-muted",
        className,
      )}
      style={
        loose
          ? {
              backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)",
              backgroundSize: `${dots}px ${dots}px`,
              backgroundPosition: `${x}px ${y}px`,
            }
          : undefined
      }
    >
      {/* Clipped and not hidden: what is hidden can still be scrolled, for example by the focus. */}
      <div
        data-keep-writing
        className={cn("absolute overflow-clip bg-white", loose && "rounded-lg shadow-lg ring-1 ring-border")}
        style={{ left: x, top: y, width: width * scale, height: height * scale }}
      >
        <iframe
          ref={frame}
          src={`/_cms/preview/${page.id}${query && `?${query}`}`}
          title={`Preview of ${name}`}
          onLoad={onLoad}
          className={cn("max-w-none origin-top-left", missing && "invisible")}
          style={{ width, height, transform: `scale(${scale})` }}
        />
      </div>
      {edges &&
        tools?.(
          {
            top: y + edges.top * scale,
            bottom: y + edges.bottom * scale,
            page: {
              ...sight,
              left: Math.max(0, x),
              right: Math.max(0, size.width - x - width * scale),
            },
          },
          sheet!,
        )}
      {sheet && writer?.(sheet)}
      {children}
      {loose && (grabbing || holding) && (
        <div {...dragging} data-grab className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      )}
      {loose && <BoardTools board={board} grabbing={grabbing} onGrabbing={setGrabbing} />}
    </div>
  );
}
