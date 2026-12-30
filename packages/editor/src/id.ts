/** Rust's IDs: the prefix and letters, numbers or hyphens. */
export const newId = (prefix: "blk_" | "pg_" | "q_" | "col_" | "pc_" | "lnk_") =>
  `${prefix}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
