import { style } from "@inkrivet/sdk";

/** What the sections with text over the page have in common. */
export const look = {
  background: style({ label: "Background", options: { paper: "Paper", white: "White" } }),
  spacing: style({
    label: "Padding",
    options: { normal: "MD", none: "None", compact: "SM", roomy: "LG" },
  }),
};

export const titleSize = style({ label: "Title size", options: { normal: "MD", small: "SM", large: "LG" } });
