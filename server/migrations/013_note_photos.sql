-- An upload may precede the first sync of an offline task. It is private
-- to the uploader until the matching task and Markdown reference commit.
CREATE TABLE note_photo_uploads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  id TEXT NOT NULL,
  jpeg BLOB NOT NULL,
  uploaded_at TEXT NOT NULL,
  PRIMARY KEY (user_id, task_id, id)
);

CREATE TABLE note_photos (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  jpeg BLOB NOT NULL,
  detached_at TEXT,
  PRIMARY KEY (task_id, id)
);

-- Deleted photos stop being readable immediately. Keep their bytes for undo
-- until the trash window ends. Permanent erasure skips this window.
CREATE TRIGGER note_photo_changes AFTER UPDATE OF notes ON tasks
WHEN OLD.notes <> NEW.notes
BEGIN
  UPDATE note_photos SET detached_at = CASE
    WHEN instr(NEW.notes, '![Photo](yarukoto-photo:' || id || ')') > 0 THEN NULL
    ELSE coalesce(detached_at, NEW.server_updated_at) END
  WHERE task_id = NEW.id;
END;
