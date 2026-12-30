import { MIN_SPAN, PARTS, type Column } from "@inkrivet/sdk/schema";
import type { Spot } from "@inkrivet/editor";
import { useLayoutEffect, useState } from "react";

/** In pixels of the page. */
export interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Measures {
  columns: Rect[];
  /** By ID. Those that are hidden are not on the page. */
  pieces: Map<string, Rect>;
  /** Side by side, with the width each one has: on a phone they are stacked. */
  wide: boolean;
}

const same = (a: ArrayLike<Element>, b: Element[]) =>
  a.length === b.length && b.every((element, i) => a[i] === element);

const piecesIn = (element: Element) => [...element.querySelectorAll<HTMLElement>("[data-cms-piece]")];

/**
 * Leaves the page with its columns like this, without waiting for the server. It only moves
 * what is there: what was just added keeps an empty place until the page is loaded again.
 */
function draw(row: HTMLElement, columns: readonly Column[]) {
  const shells = [...row.children] as HTMLElement[];
  const pieces = new Map(piecesIn(row).map((piece) => [piece.dataset.cmsPiece!, piece]));
  function blank(id: string) {
    const element = row.ownerDocument.createElement("div");
    element.dataset.cmsPiece = id;
    element.dataset.cmsBlank = "";
    return element;
  }
  const next = columns.map(({ id, span, pieces: inside }) => {
    const known = shells.find(({ dataset }) => dataset.cmsColumn === id);
    // The attributes of any other bring the site's styles.
    const shell = known ?? (shells[0]!.cloneNode(false) as HTMLElement);
    shell.dataset.cmsColumn = id;
    shell.dataset.span = String(span);
    return { shell, inside: inside.filter(({ visible }) => visible).map(({ id }) => pieces.get(id) ?? blank(id)) };
  });
  for (const { shell, inside } of next) if (!same(shell.children, inside)) shell.replaceChildren(...inside);
  const shown = next.map(({ shell }) => shell);
  if (!same(row.children, shown)) row.replaceChildren(...shown);
  row.dataset.count = String(columns.length);
}

function measure(row: HTMLElement): Measures {
  const columns = [...row.children] as HTMLElement[];
  const style = row.ownerDocument.defaultView!.getComputedStyle;
  const rects = columns.map((column) => column.getBoundingClientRect());
  return {
    columns: rects,
    pieces: new Map(piecesIn(row).map((piece) => [piece.dataset.cmsPiece!, piece.getBoundingClientRect()])),
    wide: columns.every(
      (column, i) => style(column).flexGrow === column.dataset.span && Math.abs(rects[i]!.top - rects[0]!.top) < 1,
    ),
  };
}

/** The columns of a section on the page itself, always with the ones given, and where they are. */
export function useRow(view: Document, blockId: string, columns: readonly Column[]): Measures | undefined {
  const [measures, setMeasures] = useState<Measures>();
  useLayoutEffect(() => {
    const row = view.querySelector(`[data-cms-block="${CSS.escape(blockId)}"] [data-cms-column]`)?.parentElement;
    if (!row || !columns.length) return setMeasures(undefined);
    draw(row, columns);
    // A page that is being loaded again no longer has a window, and the next one is on its way.
    const update = () => view.defaultView && setMeasures(measure(row));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(view.body);
    for (const element of [...row.children, ...piecesIn(row)]) observer.observe(element);
    view.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", update);
    };
  }, [view, blockId, columns]);
  return measures;
}

/** How far from the columns something can be dropped. */
const REACH = 60;

const middle = ({ top, bottom }: Rect) => (top + bottom) / 2;

/** Where something would go if dropped there, and the line that shows it. */
export function spotAt(
  { columns: rects, pieces: places }: Measures,
  columns: readonly Column[],
  { x, y }: { x: number; y: number },
): { spot: Spot; line: { top: number; left: number; right: number } } | undefined {
  const away = rects.map(({ top, bottom, left, right }) =>
    Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom)),
  );
  const nearest = Math.min(...away);
  if (nearest > REACH) return undefined;
  const column = away.indexOf(nearest);
  const { left, right, top } = rects[column]!;
  const shown = columns[column]!.pieces.flatMap(({ id }, index) => {
    const rect = places.get(id);
    return rect ? [{ index, rect }] : [];
  });
  const at = shown.findIndex(({ rect }) => middle(rect) > y);
  const [before, after] = at < 0 ? [shown.at(-1), undefined] : [shown[at - 1], shown[at]];
  const between = before && after ? (before.rect.bottom + after.rect.top) / 2 : undefined;
  const edge = after ? after.rect.top - 4 : before ? before.rect.bottom + 4 : top + 4;
  return {
    spot: { column, index: after?.index ?? columns[column]!.pieces.length },
    line: { top: between ?? edge, left, right },
  };
}

/** The width of column `index` if its right border were at `x`, in parts. */
export function spanAt({ columns: rects }: Measures, columns: readonly Column[], index: number, x: number): number {
  const gap = rects[1]!.left - rects[0]!.right;
  const start = rects[0]!.left;
  const part = (rects.at(-1)!.right - start - gap * (rects.length - 1)) / PARTS;
  const before = columns.slice(0, index).reduce((sum, { span }) => sum + span, 0);
  return Math.max(Math.round((x - start - gap * (index + 0.5)) / part) - before, MIN_SPAN);
}
