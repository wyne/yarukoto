-- The times of day a habit sends its reminders, as a JSON array of 'HH:mm'.
--
-- Like `view_prefs.layout`, a push that leaves the field out keeps what is
-- stored, so an app build from before habit reminders can't clear them by
-- renaming the habit.

ALTER TABLE habits ADD COLUMN reminder_times TEXT NOT NULL DEFAULT '[]';
