import { type RefObject, useEffect, useRef } from "react";
import { CONTROLS } from "./items.tsx";

export type Focus = ReturnType<typeof useFocus>;

/** Where the focus goes when whatever had it is no longer shown. `form` is the section's form. */
export function useFocus(form: RefObject<HTMLElement | null>, blockId?: string) {
  /** When closing a dialog. */
  const next = useRef<() => void>(undefined);
  const heading = () => form.current?.querySelector<HTMLElement>("h1");
  /** On mobile the form may be hidden, and there it does not get the focus. */
  const fallback = () =>
    [
      heading(),
      document.querySelector<HTMLElement>("[data-first-section]"),
      document.querySelector<HTMLElement>("[data-sidebar=trigger]"),
    ].find((element) => element?.checkVisibility());

  // The screen reader announces the section that was reached.
  const arrived = useRef(blockId);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the section changes
  useEffect(() => {
    if (arrived.current === blockId) return;
    arrived.current = blockId;
    const inside = form.current?.contains(document.activeElement);
    if (blockId && !inside) heading()?.focus();
  }, [blockId]);

  return {
    heading: () => heading()?.focus(),
    fallback: () => fallback()?.focus(),
    field(name: string) {
      const place = form.current?.querySelector(`[data-field="${CSS.escape(name)}"]`);
      // The focus may be inside the preview.
      window.focus();
      (place?.querySelector<HTMLElement>(CONTROLS) ?? heading())?.focus();
    },
    /** Before opening a dialog: closing it without choosing anything, the focus goes back to where it was. */
    remember() {
      const opener = document.activeElement as HTMLElement | null;
      next.current = () => {
        // Something else may have been pressed while it was closing.
        if (document.activeElement !== document.body) return;
        (opener?.isConnected && opener !== document.body ? opener : fallback())?.focus();
      };
    },
    /** Instead of going back, it will do this when closed. */
    afterwards(action: () => void) {
      next.current = action;
    },
    /** The dialog is already closed. */
    restore: () => next.current?.(),
  };
}
