import { useLayoutEffect, useState } from "react";

/** Real widths of the document; if they do not fit, it is scaled down. */
export const devices = { phone: 390, tablet: 768, desktop: 1440 };
export type Device = keyof typeof devices;

export interface Size {
  width: number;
  height: number;
}

/** Where the page is, in canvas pixels, and how large it looks. */
interface View {
  x: number;
  y: number;
  scale: number;
}

const STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3];
const [MIN, MAX] = [STEPS[0]!, STEPS.at(-1)!];
/** Around the page when it is fitted; below it are the zoom controls. */
const MARGIN = { side: 24, top: 24, bottom: 64 };
/** What always stays in sight of the page, however far it is moved. */
const KEPT = 80;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** How far something can follow the wheel without passing the edge that was out of sight. */
function uncover(delta: number, start: number, length: number, from: number, to: number) {
  if (delta > 0) return -Math.min(delta, Math.max(0, start + length - to));
  return Math.min(-delta, Math.max(0, from - start));
}

/**
 * The page as a sheet that is moved and zoomed. The size of its document never depends on the
 * zoom: a section as tall as the window keeps looking like it does on that device. With
 * `loose` off, the sheet fills the canvas and stays still.
 */
export function useBoard(size: Size, device: Device | undefined, loose: boolean) {
  /** Without it, the page is fitted and follows the size of the canvas. */
  const [moved, setMoved] = useState<View>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: another device or mode starts fitted
  useLayoutEffect(() => setMoved(undefined), [device, loose]);

  const margin = loose ? MARGIN : { side: 0, top: 0, bottom: 0 };
  let width = device ? devices[device] : size.width;
  if (device === "desktop" && !loose) width = Math.max(width, size.width);
  // There is no size before measuring.
  const fitted = size.width ? Math.min(1, Math.max(MIN, (size.width - 2 * margin.side) / width)) : 1;
  const height = Math.max(0, size.height - margin.top - margin.bottom) / fitted;
  const fit: View = { scale: fitted, x: Math.round((size.width - width * fitted) / 2), y: margin.top };
  const view = moved ?? fit;

  // From the last view, not the drawn one: several events may arrive between two frames.
  const change = (next: (from: View) => View) =>
    setMoved((current) => {
      const { x, y, scale } = next(current ?? fit);
      return {
        scale,
        x: clamp(x, KEPT - width * scale, size.width - KEPT),
        y: clamp(y, KEPT - height * scale, size.height - KEPT),
      };
    });

  /** The given point does not move; by default, the center. */
  function zoom(to: (scale: number) => number, at = { x: size.width / 2, y: size.height / 2 }) {
    change((from) => {
      const scale = clamp(to(from.scale), MIN, MAX);
      const ratio = scale / from.scale;
      return { scale, x: at.x - (at.x - from.x) * ratio, y: at.y - (at.y - from.y) * ratio };
    });
  }

  return {
    ...view,
    width,
    height,
    isFitted: !moved,
    canZoomIn: view.scale < MAX,
    canZoomOut: view.scale > MIN,
    fit: () => setMoved(undefined),
    zoom,
    // With some slack, 74.9% goes to 100% and not to 75%.
    zoomIn: () => zoom((scale) => STEPS.find((step) => step > scale * 1.01) ?? MAX),
    zoomOut: () => zoom((scale) => STEPS.findLast((step) => step < scale * 0.99) ?? MIN),
    pan: (dx: number, dy: number) => change((from) => ({ ...from, x: from.x + dx, y: from.y + dy })),
    /** Moves only while there is part of the page out of sight on that side. */
    reveal(dx: number, dy: number) {
      if (!moved) return;
      change(({ x, y, scale }) => ({
        scale,
        x: x + uncover(dx, x, width * scale, margin.side, size.width - margin.side),
        y: y + uncover(dy, y, height * scale, margin.top, size.height - margin.bottom),
      }));
    },
    /** Brings into view a part of the page, given in its own pixels. */
    bring(top: number, bottom: number) {
      if (!moved) return;
      change((from) => {
        const inSight = from.y + bottom * from.scale > KEPT && from.y + top * from.scale < size.height - KEPT;
        return inSight ? from : { ...from, y: margin.top - top * from.scale };
      });
    },
  };
}

export type Board = ReturnType<typeof useBoard>;
