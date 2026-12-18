-- Habits and their daily check-ins. Both are private to the person who made
-- them, like folders and saved filters, so each row carries its owner.
--
-- A check-in's id is built from its habit and date (hc:<habit>:<date>), which
-- is what lets two devices checking the same day land on one row.

CREATE TABLE habits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  schedule TEXT NOT NULL DEFAULT '{"kind":"daily"}',
  per_day INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL,
  order_key REAL NOT NULL DEFAULT 0,
  archived_at TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  server_updated_at TEXT,
  owner_id TEXT NOT NULL
);

CREATE INDEX idx_habits_owner_server_updated_at ON habits (owner_id, server_updated_at);

CREATE TABLE habit_check_ins (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL,
  date TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  server_updated_at TEXT,
  owner_id TEXT NOT NULL
);

CREATE INDEX idx_habit_check_ins_owner_server_updated_at ON habit_check_ins (owner_id, server_updated_at);
CREATE INDEX idx_habit_check_ins_habit ON habit_check_ins (habit_id);
