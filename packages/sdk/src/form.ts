/** What gets answered. Rust applies the same rules when receiving it. */
export const QUESTION_KINDS = ["name", "text", "message", "email", "phone", "choice"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

/** A question of a form, as the section stores it. */
export interface Question {
  /** The name the answer arrives under. It does not change when rewording or moving the question. */
  id: string;
  kind: QuestionKind;
  label: string;
  /** The form cannot be sent without answering it. */
  required: boolean;
  /** Only used with `choice`. */
  options: readonly string[];
  /**
   * What to read in each option, if the page is in another language. They are still sent as
   * they are in `options`.
   */
  names?: readonly string[];
}

/** The most that can be written in each answer, and when preparing the questions. */
export const LIMITS = { name: 120, text: 200, message: 2000, label: 120, option: 100, options: 30 } as const;
