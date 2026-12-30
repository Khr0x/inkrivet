import type { Draft } from "@inkrivet/client/studio";
import { createEditor } from "@inkrivet/editor";
import { useEffect, useState } from "react";
import { api } from "./api.ts";

/** The open draft. It saves by itself, also when leaving or when the connection comes back. */
export function useEditor(draft: Draft) {
  const [editor] = useState(() => createEditor(api, draft));
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (editor.store.getState().status !== "saved") event.preventDefault();
    };
    // When switching tabs or locking the phone there may not be another chance.
    const leave = () => document.visibilityState === "hidden" && void editor.flush();
    const online = () => void editor.flush();
    addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", leave);
    addEventListener("online", online);
    return () => {
      removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", leave);
      removeEventListener("online", online);
      editor.dispose();
    };
  }, [editor]);
  return editor;
}
