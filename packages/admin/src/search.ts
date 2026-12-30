/** Ignoring accents and case. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** For `Command`: only by its names, which go in `keywords`. */
export const matches = (_value: string, search: string, names: string[] = []) =>
  names.some((name) => plain(name).includes(plain(search.trim()))) ? 1 : 0;
