import { type PropsOf, anchor, defineBlock, questions, richText, text } from "@inkrivet/sdk";
import { align, descriptionSize, look, titleSize, tones } from "../look.ts";

export const contact = defineBlock({
  type: "contact",
  version: 1,
  label: "Contact form",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [2, 3], colors: tones }),
    description: richText({ label: "Description", max: 280, colors: tones }),
    questions: questions({
      label: "Questions",
      max: 20,
      required: true,
      start: [
        { kind: "email", label: "Work email", required: true },
        { kind: "message", label: "What do you want to run?", required: true },
      ],
    }),
    submitLabel: text({ label: "Button", max: 40 }),
    sentMessage: text({ label: "Message once received", max: 200 }),
    privacy: text({ label: "Privacy notice", max: 400 }),
    ...look("pink"),
    align,
    titleSize,
    descriptionSize,
  },
});

export type ContactProps = PropsOf<typeof contact>;
