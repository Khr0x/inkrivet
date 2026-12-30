import type { Editor, Place } from "@inkrivet/editor";
import { useEffect } from "react";
import { toast } from "sonner";

export type Undo = ReturnType<typeof useUndo>;

interface UndoOptions {
  editor: Editor;
  /** Goes to where the change was. */
  show: (place: Place) => void;
  announce: (text: string) => void;
}

/** Undo and redo: with buttons, with the keyboard and from the notices. */
export function useUndo({ editor, show, announce }: UndoOptions) {
  function step(move: typeof editor.undo) {
    const target = move();
    if (target) show(target);
    if (target && !target.blockId) announce(`Change ${move === editor.undo ? "undone" : "redone"}`);
  }
  const undo = () => step(editor.undo);
  const redo = () => step(editor.redo);

  function onKeyDown(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const again = key === "y" || (key === "z" && event.shiftKey);
    if (!again && key !== "z") return;
    // The browser's own only knows the focused field and would leave the document behind.
    event.preventDefault();
    // With a dialog open, what changed would not be visible.
    if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
    (again ? redo : undo)();
  }
  useEffect(() => {
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  });

  /** Removes the notice once it no longer talks about the last thing done: its "Undo" would not work either. */
  function untilNextChange(id: string | number) {
    const done = editor.store.getState().undo.at(-1);
    const stop = editor.store.subscribe(({ undo }) => {
      if (undo.at(-1) === done) return;
      stop();
      toast.dismiss(id);
    });
  }
  return { undo, redo, onKeyDown, untilNextChange, action: { label: "Undo", onClick: undo } };
}
