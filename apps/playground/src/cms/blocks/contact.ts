import { type PropsOf, anchor, defineBlock, questions, richText, text } from "@inkrivet/sdk";
import { look, titleSize } from "./look.ts";

export const contact = defineBlock({
  type: "contact",
  version: 1,
  label: "Contact form",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [2, 3] }),
    description: richText({ label: "Description", max: 280 }),
    questions: questions({
      label: "Questions",
      max: 20,
      required: true,
      start: [
        { kind: "name", label: "Name", required: true },
        { kind: "email", label: "Email", required: true },
        { kind: "phone", label: "Phone" },
        { kind: "message", label: "Message", required: true },
      ],
    }),
    submitLabel: text({ label: "Button", max: 40 }),
    sentMessage: text({ label: "Message once received", max: 200 }),
    privacy: text({ label: "Privacy notice", max: 400 }),
    ...look,
    titleSize,
  },
});

export type ContactProps = PropsOf<typeof contact>;
