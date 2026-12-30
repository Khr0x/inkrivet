/** `2026-03-31`, if it is on the calendar. */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** As it is read in that language: `March 31, 2026`. An empty one stays empty. */
export const formatDate = (date: string, language: string, dateStyle: "long" | "medium" = "long"): string =>
  isDate(date)
    ? // It is a day, the same one everywhere: not an instant.
      new Intl.DateTimeFormat(language, { dateStyle, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))
    : "";
