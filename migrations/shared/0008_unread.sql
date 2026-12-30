-- Unread messages only: counting them does not go through the rest.
CREATE INDEX form_submissions_unread ON form_submissions (id) WHERE read_at IS NULL;
