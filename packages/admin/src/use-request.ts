import type { StudioErrorCode } from "@inkrivet/client/studio";
import { useState } from "react";
import { codeOf, explain } from "./api.ts";

/** Handles a failure its own way. Returns `true` if it did; otherwise it is explained like the rest. */
type Rescue = (code?: StudioErrorCode) => boolean | Promise<boolean>;

/** What a dialog requests from the server: whether it is in progress and what failed. */
export function useRequest(onExpired: () => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  function fail(error: unknown) {
    if (codeOf(error) === "unauthenticated") onExpired();
    else setProblem(explain(error));
  }
  async function run(work: () => Promise<void>, rescue?: Rescue) {
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (error) {
      if (!(await rescue?.(codeOf(error)))) fail(error);
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, setProblem, fail, run };
}
