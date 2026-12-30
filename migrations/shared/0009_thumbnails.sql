-- Thumbnail for the panel. It is `public_file` if the image was already small, and NULL in
-- those older than this column until the server creates it on startup.
ALTER TABLE assets ADD COLUMN thumbnail_file TEXT;
