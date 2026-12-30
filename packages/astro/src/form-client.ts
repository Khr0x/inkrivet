import { wordsIn } from "./words.ts";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
interface Problem {
  code?: string;
  message?: string;
  issues?: { field: string; code: string }[];
}

/** Sends without leaving the page and keeps what was written if something fails. */
export function enhance(form: HTMLFormElement) {
  const sent = form.parentElement!.querySelector<HTMLElement>("[data-form-sent]")!;
  const problem = form.querySelector<HTMLElement>("[data-form-problem]")!;
  const button = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const language = form.closest<HTMLElement>("[lang]")?.lang ?? "";
  const words = wordsIn(language);
  /** The same on every retry, so the server does not store it twice. */
  let key = "";
  let sending = false;

  const tell = (text: string) => {
    problem.textContent = text;
    problem.hidden = !text;
  };

  form.addEventListener("input", ({ target }) => {
    // With other content it is another submission.
    key = "";
    (target as Control).setCustomValidity("");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending) return;
    sending = true;
    key ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form)) body.append(name, String(value));
    body.set("_submission", key);
    tell("");
    button.setAttribute("aria-disabled", "true");
    try {
      const response = await fetch(form.getAttribute("action")!, {
        method: "POST",
        headers: { accept: "application/json" },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) {
        form.hidden = true;
        sent.hidden = false;
        sent.focus();
        return;
      }
      const { code = "", message, issues = [] }: Problem = await response.json().catch(() => ({}));
      for (const { field, code } of issues) {
        const control = form.elements.namedItem(field) as Control | null;
        control?.setCustomValidity(words.answers[code] ?? words.wrongAnswer);
      }
      // Something this page does not ask is missing: another version was published meanwhile.
      if (issues.some(({ field }) => !form.elements.namedItem(field))) {
        tell(words.formChanged);
      } else if (issues.length) form.reportValidity();
      // The server explains itself in English, with more detail.
      else tell((language.startsWith("en") && message) || (words.problems[code] ?? words.notSent));
    } catch {
      tell(words.offline);
    } finally {
      sending = false;
      button.removeAttribute("aria-disabled");
    }
  });
}
