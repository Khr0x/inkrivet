import type { Document } from "@inkrivet/client/studio";
import { useEffect, useState } from "react";
import { api } from "./api.ts";

/** What visitors see: `undefined` if it is not known yet; `null` if nothing. */
export function usePublished() {
  const [published, setPublished] = useState<Document | null>();
  async function refresh() {
    try {
      setPublished((await api.review()).published ?? null);
    } catch {
      // It is only for guidance: work goes on without knowing it.
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when opening; afterwards it is requested with `refresh`
  useEffect(() => void refresh(), []);
  return [published, refresh] as const;
}

/** How many messages are unread, if the account can read them. */
export function useUnread(canRead: boolean) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!canRead) return;
    // Coming back to the panel there may be others. If it fails, they show when opened.
    const count = () => {
      if (document.visibilityState === "visible") api.unread().then(setUnread, () => {});
    };
    count();
    document.addEventListener("visibilitychange", count);
    return () => document.removeEventListener("visibilitychange", count);
  }, [canRead]);
  return [unread, setUnread] as const;
}
