import { AlignCenter, AlignLeft, AlignRight, type LucideIcon } from "lucide-react";
import type { SelectOption } from "./describe.ts";

export const ALIGN: Record<string, LucideIcon> = { left: AlignLeft, center: AlignCenter, right: AlignRight };

/** Whether an option is about where something goes: it is drawn instead of named. */
export const isAlignment = (options: readonly SelectOption[]) => options.every(({ value }) => ALIGN[value]);

/** Where a photo that is cut can be looked at, row by row. */
export const SPOTS = [
  ...["top-left", "top", "top-right"],
  ...["left", "center", "right"],
  ...["bottom-left", "bottom", "bottom-right"],
];

/** The options in their place, if they are those nine. */
export const spotsIn = (options: readonly SelectOption[]) => {
  const spots = SPOTS.flatMap((spot) => options.filter(({ value }) => value === spot));
  return spots.length === SPOTS.length && options.length === SPOTS.length ? spots : undefined;
};
