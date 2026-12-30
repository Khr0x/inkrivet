import { type Document, type Draft, type Issue, type Studio, StudioError } from "@inkrivet/client/studio";
import { createStore } from "zustand/vanilla";
import { type Change, type Command, type Target, apply, conflictChanges, equal, readField } from "./document.ts";

export type Status =
  | "saved"
  /** There are changes not sent yet. */
  | "pending"
  | "saving"
  /** No answer from the server. It retries by itself. */
  | "offline"
  /** The server rejected specific fields, in `issues`. Retried when they are fixed. */
  | "invalid"
  /** Another rejection, in `message`. */
  | "failed"
  /** Someone else saved before. Waits for `resolve`. */
  | "conflict"
  /** The session expired. Waits for `resume`. */
  | "signedOut";

/** What changed: a page, a section or one of its fields. */
export type Place = Pick<Target, "pageId"> & Partial<Target>;

interface Step {
  place: Place;
  before: Document;
  after: Document;
  /** Time of the last keystroke, if it is continuous typing. */
  typedAt?: number;
}

export interface EditorState {
  document: Document;
  /** The last one the server confirmed. */
  revision: number;
  status: Status;
  message: string;
  issues: Issue[];
  /** My changes against the server's version, only in `conflict`. */
  changes: Change[];
  undo: Step[];
  redo: Step[];
}

export type Editor = ReturnType<typeof createEditor>;

const HISTORY = 200;
const TYPING_PAUSE = 1000;
const RETRY = 5000;

/**
 * Document open in the editor. It saves by itself after a pause, with at most one write in
 * flight, and never discards what was written because of a failure.
 */
export function createEditor(
  api: Pick<Studio, "draft" | "saveDraft">,
  draft: Draft,
  { delay = 800, now = Date.now }: { delay?: number; now?: () => number } = {},
) {
  /** The last thing the server confirmed. */
  let confirmed = draft;
  let remote: Draft | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> | undefined;

  const store = createStore<EditorState>(() => ({
    document: draft.document,
    revision: draft.revision,
    status: "saved",
    message: "",
    issues: [],
    changes: [],
    undo: [],
    redo: [],
  }));
  const { getState, setState } = store;
  const waiting = () => ["conflict", "signedOut"].includes(getState().status);

  function schedule(wait: number) {
    clearTimeout(timer);
    timer = setTimeout(flush, wait);
  }

  /** Marks the document as changed and schedules sending it. */
  function touched(wait = delay) {
    if (waiting()) return;
    if (!saving) setState({ status: "pending" });
    schedule(wait);
  }

  function record(step: Step, undo = getState().undo) {
    setState({ document: step.after, undo: [...undo, step].slice(-HISTORY), redo: [] });
  }

  /** Sends what is pending right away. Finishes when nothing is left in flight. */
  function flush(): Promise<void> {
    clearTimeout(timer);
    if (saving) return saving;
    if (waiting()) return Promise.resolve();
    if (getState().document === confirmed.document) {
      setState({ status: "saved" });
      return Promise.resolve();
    }
    setState({ status: "saving" });
    const { document } = getState();
    saving = send(document).finally(() => {
      saving = undefined;
      // What was written meanwhile. A failure already scheduled its retry.
      const { status } = getState();
      if (getState().document !== document && !waiting() && status !== "offline") touched();
    });
    return saving;
  }

  async function send(document: Document) {
    try {
      const revision = await api.saveDraft(confirmed.revision, document);
      confirm({ revision, document });
    } catch (error) {
      if (error instanceof StudioError && ["stale_revision", "revision_required"].includes(error.code)) {
        await compare(document);
      } else {
        fail(error);
      }
    }
  }

  function confirm(draft: Draft) {
    confirmed = draft;
    setState({ status: "saved", revision: draft.revision, message: "", issues: [] });
  }

  /** The revision moved on. It may be someone else's, or a save of mine without an answer. */
  async function compare(sent: Document) {
    try {
      const current = await api.draft();
      if (equal(current.document, sent)) {
        confirm({ revision: current.revision, document: sent });
        return;
      }
      const changes = conflictChanges(confirmed.document, getState().document, current.document);
      remote = current;
      setState({ status: "conflict", changes });
    } catch (error) {
      fail(error);
    }
  }

  function fail(error: unknown) {
    const { code, message, issues } =
      error instanceof StudioError ? error : new StudioError("invalid_request", String(error));
    switch (code) {
      case "unauthenticated":
        setState({ status: "signedOut", message });
        break;
      case "validation_failed":
        setState({ status: "invalid", message, issues });
        break;
      case "network":
      case "unavailable":
      case "rate_limited":
        setState({ status: "offline", message });
        schedule(RETRY);
        break;
      default:
        setState({ status: "failed", message });
    }
  }

  function step(from: "undo" | "redo", to: "undo" | "redo"): Place | undefined {
    const last = getState()[from].at(-1);
    if (!last) return undefined;
    setState((state) => ({
      document: from === "undo" ? last.before : last.after,
      [from]: state[from].slice(0, -1),
      [to]: [...state[to], { ...last, typedAt: undefined }],
    }));
    touched();
    return last.place;
  }

  return {
    store,
    flush,

    /** `typing` groups consecutive keystrokes into a single undo step. */
    edit(target: Target, value: unknown, { typing = false } = {}) {
      const { document, undo } = getState();
      if (equal(readField(document, target), value)) return;
      const last = undo.at(-1);
      const time = now();
      const continues =
        typing && last?.typedAt !== undefined && time - last.typedAt < TYPING_PAUSE && equal(last.place, target);
      const step: Step = {
        place: target,
        before: continues ? last.before : document,
        after: apply(document, { op: "field.set", ...target, value }),
        ...(typing && { typedAt: time }),
      };
      record(step, continues ? undo.slice(0, -1) : undo);
      touched();
    },

    /**
     * Changes pages or sections, in a single undo step. Saved right away: there is nothing
     * else to type.
     */
    change(place: Place, ...commands: Command[]) {
      if (!commands.length) return;
      const { document } = getState();
      record({ place, before: document, after: commands.reduce(apply, document) });
      touched(0);
    },

    /** They return what changed, to show it. */
    undo: () => step("undo", "redo"),
    redo: () => step("redo", "undo"),

    /** The server changed the whole draft at my request. It can be undone. */
    adopt(draft: Draft, place: Place) {
      record({ place, before: getState().document, after: draft.document });
      confirm(draft);
    },

    /** Fetches what someone else may have saved, if there are no changes of mine to send. */
    async pull() {
      const current = await api.draft();
      const { status, document } = getState();
      if (status !== "saved" || document !== confirmed.document || current.revision === confirmed.revision) return;
      confirmed = current;
      // Undo referred to the previous version.
      setState({ ...current, undo: [], redo: [] });
    },

    /** Another part of the panel found out that the session expired. */
    expire() {
      if (getState().status !== "conflict") setState({ status: "signedOut" });
    },

    /** After signing in again. */
    resume() {
      if (getState().status !== "signedOut") return Promise.resolve();
      setState({ status: "pending", message: "" });
      return flush();
    },

    /** Leaves the conflict with the server's version plus whichever of my changes are chosen. */
    resolve(keep: readonly Change[]) {
      if (getState().status !== "conflict" || !remote) return;
      confirmed = remote;
      remote = undefined;
      const document = keep
        .filter((change) => change.kind !== "gone")
        .reduce((result, { command }) => apply(result, command), confirmed.document);
      // Undo referred to the previous version.
      setState({
        document,
        revision: confirmed.revision,
        status: "saved",
        changes: [],
        issues: [],
        undo: [],
        redo: [],
      });
      if (document !== confirmed.document) touched();
    },

    dispose: () => clearTimeout(timer),
  };
}
