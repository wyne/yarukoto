-- Whether a view draws its groups as sections ('list') or as board columns ('board').
--
-- Like `tasks.repeat`, a push that leaves the field out keeps what is stored, so an
-- app build from before boards can't turn a board back into a list by touching the
-- view's sort.

ALTER TABLE view_prefs ADD COLUMN layout TEXT NOT NULL DEFAULT 'list';
