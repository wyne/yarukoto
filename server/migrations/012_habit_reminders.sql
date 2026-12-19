-- The times of day a habit sends its reminders, as a JSON array of 'HH:mm',
-- and whether it also reminds before the time it is usually done.
--
-- Like `view_prefs.layout`, a push that leaves either field out keeps what is
-- stored, so an app build from before habit reminders can't clear them by
-- renaming the habit.

ALTER TABLE habits ADD COLUMN reminder_times TEXT NOT NULL DEFAULT '[]';
ALTER TABLE habits ADD COLUMN smart_reminder INTEGER NOT NULL DEFAULT 0;
