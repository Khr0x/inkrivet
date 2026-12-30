/** What goes around the content of every page. Its options are edited there, apart from the rest. */
export const AREAS = ["header", "footer"] as const;
export type Area = (typeof AREAS)[number];

/** The `headerLayout` of a site is the `layout` of its header; its `palette` is of the whole site. */
export function areaOf(style: string): { area?: Area; name: string } {
  const [, area, first, rest] = style.match(/^(header|footer)([A-Z])(.*)$/) ?? [];
  return area ? { area: area as Area, name: first!.toLowerCase() + rest } : { name: style };
}

/** How a style is written on the page: `titleSize` is `data-title-size`. */
export const styleAttribute = (name: string) =>
  `data-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

/** The names of the sizes, from the smallest to the largest. */
export const SIZES = ["None", "XS", "SM", "MD", "LG", "XL", "2XL"];
