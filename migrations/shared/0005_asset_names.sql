-- How editors recognize each image. When uploaded, the file name; it does not appear in
-- any public address.
ALTER TABLE assets ADD COLUMN name TEXT NOT NULL DEFAULT '';
UPDATE assets SET name = substr(id, 5);
