import { media, style } from "@inkrivet/sdk";

/** The values are from the first palette; the names are what each one is in all of them. */
export const grounds = {
  cobalt: "Main",
  ink: "Dark",
  pink: "Accent",
  yellow: "Bright",
  mist: "Light",
  white: "White",
};
type Ground = keyof typeof grounds;

/** Color behind something, starting with its own. `site.css` says what goes on top of each one. */
export const ground = (first: Ground) =>
  style({ label: "Background", options: { [first]: grounds[first], ...grounds } as typeof grounds });

/** Colors for some words of a text. `site.css` says what each one is on each background. */
export const tones = { accent: "Accent", soft: "Soft", highlight: "Highlighted" };

export const align = style({ label: "Alignment", options: { left: "Left", center: "Center", right: "Right" } });

/** Drawn by `Icon.astro`. */
export const icons = {
  none: "None",
  arrow: "Arrow",
  outside: "To another site",
  chat: "Chat",
  phone: "Phone",
  mail: "Email",
  calendar: "Calendar",
  download: "Download",
  play: "Play",
  cart: "Cart",
  check: "Check",
};

export const sizes = { normal: "MD", small: "SM", large: "LG", huge: "XL" };
const spaces = { normal: "MD", none: "None", tiny: "XS", small: "SM", large: "LG", huge: "XL" };
export const above = style({ label: "Padding top", options: spaces });
export const below = style({ label: "Padding bottom", options: spaces });
/** Without `none`: text against the edge of the window always looks wrong. */
export const sides = style({
  label: "Padding left and right",
  options: sizes,
});
/** Of what has its own background or border inside a column. */
export const inner = style({
  label: "Padding",
  options: sizes,
});

/** What stays in sight of a photo that is cut. */
const focusOn = (label: string) =>
  style({
    label,
    options: {
      center: "Center",
      "top-left": "Top left",
      top: "Top",
      "top-right": "Top right",
      left: "Left",
      right: "Right",
      "bottom-left": "Bottom left",
      bottom: "Bottom",
      "bottom-right": "Bottom right",
    },
  });
export const focus = focusOn("Focus point");
export const corners = style({
  label: "Rounded corners",
  options: { none: "None", small: "SM", medium: "MD", large: "LG", huge: "XL" },
});
/** Of an image, a video or a gallery inside its column. */
export const width = style({
  label: "Width",
  options: { full: "100%", most: "75%", half: "50%", third: "33%" },
});

export const titleSize = style({ label: "Title size", options: sizes });
export const descriptionSize = style({ label: "Description size", options: sizes });

/** What every section lets choose, starting with its own background. */
export const look = (first: Ground) => ({
  background: ground(first),
  above,
  below,
  sides,
  photo: media({ label: "Background photo" }),
  photoFocus: focusOn("Focus point of the background photo"),
  shade: style({
    label: "Color over the background photo",
    options: { strong: "Strong", medium: "Medium", light: "Light" },
  }),
});

export type Look = Record<keyof ReturnType<typeof look>, string>;
/** For the section: `site.css` says what each one means. */
export const lookAttrs = ({
  background,
  above,
  below,
  sides,
}: Pick<Look, "background" | "above" | "below" | "sides">) => ({
  "data-background": background,
  "data-above": above,
  "data-below": below,
  "data-sides": sides,
});
