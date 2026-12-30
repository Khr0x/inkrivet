// No components here: `inkrivet manifest` also reads it, outside Astro.
import { defineSite, style } from "@inkrivet/sdk";
import { columnsBlock } from "./blocks/columns.ts";
import { contact } from "./blocks/contact.ts";
import { features } from "./blocks/features.ts";
import { hero } from "./blocks/hero.ts";
import { post } from "./blocks/post.ts";
import { posts } from "./blocks/posts.ts";
import { pricing } from "./blocks/pricing.ts";
import { showcase } from "./blocks/showcase.ts";
import { blog } from "./collections.ts";
import { above, below, ground, sides, sizes } from "./look.ts";

export default defineSite({
  id: "cronda",
  themes: ["cronda"],
  // `site.css` says what each option means, and `Default.astro` those of the header and the
  // footer. The samples are its main, accent, bright and dark.
  style: {
    palette: style({
      label: "Colors",
      options: {
        cobalt: { label: "Cobalt", colors: ["#1f3bff", "#ff9ad5", "#ffd92e", "#0a0f33"] },
        forest: { label: "Forest", colors: ["#0a6b4e", "#ffb39c", "#d9f35a", "#06281f"] },
        violet: { label: "Violet", colors: ["#6a26f5", "#7ff0cf", "#ffbe55", "#1a0b38"] },
        ember: { label: "Ember", colors: ["#c42a10", "#ffc3a3", "#ffd766", "#2b0f0a"] },
      },
    }),
    font: style({
      label: "Font",
      options: { wide: "Wide", geometric: "Geometric", serif: "With serifs", mono: "Typewriter" },
    }),
    buttons: style({ label: "Buttons", options: { square: "Square", rounded: "Rounded", pill: "Pill" } }),

    headerLayout: style({
      label: "Layout",
      options: { apart: "Apart", together: "Together", center: "Centered" },
    }),
    headerBackground: ground("cobalt"),
    headerSize: style({ label: "Text size", options: { normal: "MD", small: "SM", large: "LG" } }),
    headerMenu: style({ label: "Active link", options: { line: "Line", filled: "Filled", bold: "Bold" } }),
    headerMark: style({ label: "Logo", options: { shown: "Shown", hidden: "Hidden" } }),
    headerLine: style({ label: "Border bottom", options: { none: "None", thin: "Thin", thick: "Thick" } }),
    headerScroll: style({ label: "Position", options: { leaves: "Static", stays: "Sticky" } }),
    headerSpace: style({ label: "Padding top and bottom", options: sizes }),
    headerSides: sides,

    footerLayout: style({ label: "Alignment", options: { left: "Left", center: "Center", right: "Right" } }),
    footerBackground: ground("ink"),
    footerName: style({ label: "Site name", options: { big: "Big", medium: "Medium", hidden: "Hidden" } }),
    footerMenu: style({ label: "Menu", options: { hidden: "Hidden", shown: "Shown" } }),
    footerSize: style({ label: "Text size", options: { normal: "MD", small: "SM", large: "LG" } }),
    footerAbove: above,
    footerBelow: below,
    footerSides: sides,
  },
  layouts: ["default"],
  blocks: [columnsBlock, hero, features, showcase, pricing, posts, contact, post],
  collections: [blog],
});
