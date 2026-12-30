// No components here: `inkrivet manifest` also reads it, outside Astro.
import { defineSite, style } from "@inkrivet/sdk";
import { columnsBlock } from "./blocks/columns.ts";
import { contact } from "./blocks/contact.ts";
import { hero } from "./blocks/hero.ts";
import { products } from "./blocks/products.ts";

export default defineSite({
  id: "loma-cafe",
  themes: ["loma"],
  // `Base.astro` says what each option means, and `Default.astro` those of the header and the footer.
  style: {
    palette: style({
      label: "Colors",
      options: {
        leaf: { label: "Leaf", colors: ["#17352b", "#b3261e", "#eef1ea"] },
        cocoa: { label: "Cocoa", colors: ["#3a2117", "#9c4a10", "#f6efe5"] },
        lake: { label: "Lake", colors: ["#12304a", "#0b6a7c", "#ebf1f5"] },
      },
    }),
    font: style({ label: "Headings", options: { serif: "With serifs", plain: "Plain" } }),
    buttons: style({ label: "Buttons", options: { soft: "Soft corners", square: "Square", pill: "Pill" } }),
    headerLayout: style({ label: "Layout", options: { apart: "Apart", center: "Centered" } }),
    headerBackground: style({ label: "Background", options: { paper: "Paper", white: "White", dark: "Dark" } }),
    headerSpace: style({ label: "Padding", options: { normal: "MD", compact: "SM", roomy: "LG" } }),
    footerLayout: style({ label: "Alignment", options: { left: "Left", center: "Center", right: "Right" } }),
    footerBackground: style({ label: "Background", options: { paper: "Paper", white: "White", dark: "Dark" } }),
    footerSpace: style({ label: "Padding", options: { normal: "MD", compact: "SM", roomy: "LG" } }),
  },
  layouts: ["default"],
  blocks: [hero, products, contact, columnsBlock],
});
