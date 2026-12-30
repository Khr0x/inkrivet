import type { SavedSection } from "@inkrivet/client/studio";
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { useRequest } from "./use-request.ts";

export type Saved = ReturnType<typeof useSaved>;

/** The sections kept to use them again, common to every account. */
export function useSaved(onExpired: () => void) {
  const [sections, setSections] = useState<SavedSection[]>([]);
  const { problem, run } = useRequest(onExpired);
  const refresh = () => run(async () => setSections(await api.sections()));
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when opening; afterwards it is requested with `refresh`
  useEffect(() => void refresh(), []);
  return { sections, setSections, problem, refresh, onExpired };
}
