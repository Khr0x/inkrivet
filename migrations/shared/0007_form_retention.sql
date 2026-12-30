-- A single row. Without it, or without a limit, messages are kept until someone deletes them.
CREATE TABLE form_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  retention_days INTEGER CHECK (retention_days >= 1),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX form_submissions_created ON form_submissions (created_at);
