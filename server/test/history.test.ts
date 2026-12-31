import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { SERVER_FEATURES } from '@yarukoto/domain/types';
import { runMigrations } from '../src/db';
import { registerHistoryRoutes } from '../src/routes/history';
import { createTask, updateTask } from '../src/taskService';
import { authedApp, OWNER_AUTH } from './helpers';

test('a task history pairs each revision with the one before it, newest first', async () => {
  const db = new Database(':memory:');
  runMigrations(db);
  const app = authedApp(db);
  registerHistoryRoutes(app, db);
  await app.ready();

  const created = createTask(db, { title: 'water plants' });
  updateTask(db, created.id, { priority: 'high' });
  updateTask(db, created.id, { title: 'water the plants' });

  const res = await app.inject({ headers: OWNER_AUTH, method: 'GET', url: `/api/v1/tasks/${created.id}/history` });
  const { revisions } = res.json();
  assert.deepEqual(
    revisions.map((r: { op: string; task: { title: string } }) => [r.op, r.task.title]),
    [
      ['update', 'water the plants'],
      ['update', 'water plants'],
      ['create', 'water plants'],
    ]
  );
  assert.equal(revisions[0].previousTask.title, 'water plants');
  assert.equal(revisions[1].previousTask.priority, 'none');
  assert.equal(revisions[2].previousTask, null);
  assert.ok(revisions[0].id > revisions[1].id);
  assert.ok(revisions.every((r: { taskId: string }) => r.taskId === created.id));

  const missing = await app.inject({ headers: OWNER_AUTH, method: 'GET', url: '/api/v1/tasks/nope/history' });
  assert.deepEqual(missing.json(), { revisions: [] });
});

test('the task history is advertised', () => {
  assert.ok(SERVER_FEATURES.includes('taskHistory'));
});

test('daily activity counts each day in the asked-for time zone', async () => {
  const db = new Database(':memory:');
  runMigrations(db);
  const app = authedApp(db);
  registerHistoryRoutes(app, db);
  await app.ready();
  const daily = async (query: string) =>
    app.inject({ headers: OWNER_AUTH, method: 'GET', url: `/api/v1/activity/daily?${query}` });

  const { id } = createTask(db, { title: 'water plants' });
  updateTask(db, id, { priority: 'high' });
  updateTask(db, id, { completed: true });
  updateTask(db, id, { completed: false });
  const old = createTask(db, { title: 'long ago' });
  const other = createTask(db, { title: 'someone else' });
  db.prepare("UPDATE tasks SET owner_id = 'u-other' WHERE id = ?").run(other.id);

  // 03:00 UTC two days ago is still the day before in New York.
  const early = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const before = new Date(Date.parse(early) - 86400000).toISOString().slice(0, 10);
  db.prepare('UPDATE task_revisions SET recorded_at = ? WHERE task_id = ?').run(`${early}T03:00:00.000Z`, id);
  db.prepare("UPDATE task_revisions SET recorded_at = '2020-01-01T00:00:00.000Z' WHERE task_id = ?").run(old.id);
  db.prepare('UPDATE task_revisions SET id = -1 WHERE task_id = ?').run(old.id);

  const utc = (await daily('days=7&timeZone=UTC')).json().days;
  assert.equal(utc.length, 7);
  assert.equal(utc.at(-1).date, new Date().toISOString().slice(0, 10));
  const counted = (days: { create: number }[]) => days.filter((day) => day.create > 0);
  assert.deepEqual(counted(utc), [{ date: early, create: 1, edit: 1, complete: 2, delete: 0 }]);
  const newYork = (await daily('days=7&timeZone=America/New_York')).json().days;
  assert.deepEqual(counted(newYork), [{ date: before, create: 1, edit: 1, complete: 2, delete: 0 }]);

  assert.equal((await daily('')).json().days.length, 30);
  assert.equal((await daily('days=9999')).json().days.length, 90);
  assert.equal((await daily('timeZone=Nowhere')).statusCode, 400);
  assert.ok(SERVER_FEATURES.includes('activityGraph'));
});
