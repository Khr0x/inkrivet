import { StudioError, type StudioErrorCode, createStudio } from "@inkrivet/client/studio";

/** Shared by the whole panel: it remembers the session token. */
export const api = createStudio();

/** The reason, if the server or the connection gave one. */
export const codeOf = (error: unknown): StudioErrorCode | undefined =>
  error instanceof StudioError ? error.code : undefined;

/** Message for people. Those from the server already come worded for them. */
export function explain(error: unknown): string {
  if (!(error instanceof StudioError)) return "Something failed in the panel. Reload the page.";
  if (error.code === "network") return "There is no connection to the server. Try again.";
  return error.message.charAt(0).toUpperCase() + error.message.slice(1) + (/[.!?]$/.test(error.message) ? "" : ".");
}
