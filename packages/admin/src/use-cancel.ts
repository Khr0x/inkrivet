import { useEffect } from "react";

/** Escape leaves everything as it was, with the focus in the panel or on the page. */
export function useCancel(view: Document, active: boolean, cancel: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && cancel();
    for (const target of [document, view]) target.addEventListener("keydown", onKeyDown);
    return () => {
      for (const target of [document, view]) target.removeEventListener("keydown", onKeyDown);
    };
  });
}
