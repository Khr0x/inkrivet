-- Sections kept to use them again. What goes into a page is a copy: these never reach a
-- release, and restoring one does not touch them.
CREATE TABLE saved_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  block_json TEXT NOT NULL CHECK (json_valid(block_json)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
