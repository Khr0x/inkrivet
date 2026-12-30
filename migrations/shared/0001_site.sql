-- Shared by SQLite and D1.

-- A single row: the draft of this installation.
CREATE TABLE site_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  draft_rev INTEGER NOT NULL CHECK (draft_rev >= 1),
  draft_json TEXT NOT NULL CHECK (json_valid(draft_json)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One immutable row per published revision. The active one has the highest source_rev.
CREATE TABLE releases (
  source_rev INTEGER PRIMARY KEY CHECK (source_rev >= 1),
  document_json TEXT NOT NULL CHECK (json_valid(document_json)),
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
