-- What visitors send. It is kept apart from the content: it is neither published nor part
-- of its versions. Stores the questions as they were asked, even if they change later.
CREATE TABLE form_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- Chosen by the browser, so that a retry is not stored twice.
  submission_key TEXT NOT NULL UNIQUE,
  form_id TEXT NOT NULL,
  form_label TEXT NOT NULL,
  page_path TEXT NOT NULL,
  answers_json TEXT NOT NULL CHECK (json_valid(answers_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at TEXT
);
