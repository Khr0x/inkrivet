-- Media in the library. The row is created once its files are complete.
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  original_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  -- Derivative visitors see, without the original's metadata.
  public_file TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  -- Archiving removes it from the library, but the versions that use it remain valid.
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'archived')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
