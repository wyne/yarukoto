import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { authedApp, OWNER_AUTH } from './helpers';
import { Habit, HabitCheckIn, SERVER_FEATURES } from '@yarukoto/domain/types';
import { habitCheckInId } from '@yarukoto/domain/habits';
import { runMigrations } from '../src/db';
import { registerSyncRoutes } from '../src/routes/sync';
import { runRetention } from '../src/retention';
import { eraseHousehold } from '../src/household';
import { OWNER_VIEWER } from '../src/access';

function openDb(): Database.Database {
  const db = new Database(':memory:');
  runMigrations(db);
  return db;
}

function habit(id: string, fields: Partial<Habit> = {}): Habit {
  return {
    id,
    name: id,
    color: '#0E8A8A',
    schedule: { kind: 'daily' },
    perDay: 1,
    startDate: '2026-12-01',
    order: 0,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...fields,
  };
}

function checkIn(habitId: string, date: string, fields: Partial<HabitCheckIn> = {}): HabitCheckIn {
  return { id: habitCheckInId(habitId, date), habitId, date, count: 1, updatedAt: '2026-12-02T00:00:00.000Z', ...fields };
}

async function syncApp(db: Database.Database) {
  const app = authedApp(db);
  registerSyncRoutes(app, db);
  await app.ready();
  return app;
}

const push = (app: Awaited<ReturnType<typeof syncApp>>, payload: object) =>
  app.inject({ method: 'POST', url: '/api/v1/sync', headers: OWNER_AUTH, payload });
const pull = async (app: Awaited<ReturnType<typeof syncApp>>, since?: string) =>
  (await app.inject({ method: 'GET', url: `/api/v1/sync${since ? `?since=${encodeURIComponent(since)}` : ''}`, headers: OWNER_AUTH })).json();

test('habits are advertised', () => {
  assert.ok(SERVER_FEATURES.includes('habits'));
});

test('habits and check-ins round-trip through sync', async () => {
  const app = await syncApp(openDb());
  const schedule = { kind: 'interval', every: 3, unit: 'day' } as const;
  const res = await push(app, {
    habits: [habit('h-1', { schedule, perDay: 2 })],
    habitCheckIns: [checkIn('h-1', '2026-12-02', { count: 2 })],
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().habits.length, 1);
  assert.equal(res.json().habitCheckIns.length, 1);

  const body = await pull(app);
  assert.deepEqual(body.habits[0].schedule, schedule);
  assert.equal(body.habits[0].perDay, 2);
  assert.equal(body.habitCheckIns[0].count, 2);
  assert.equal(body.habitCheckIns[0].date, '2026-12-02');
});

test('a check-in under the wrong id, or for an unknown habit, is dropped', async () => {
  const app = await syncApp(openDb());
  await push(app, { habits: [habit('h-1')] });
  const res = await push(app, {
    habitCheckIns: [
      { ...checkIn('h-1', '2026-12-02'), id: 'hc-random' },
      checkIn('h-missing', '2026-12-02'),
      checkIn('h-1', 'not-a-date'),
    ],
  });
  assert.equal(res.json().habitCheckIns.length, 0);
  assert.equal((await pull(app)).habitCheckIns.length, 0);
});

test('check-ins follow last-write-wins, so undoing a day sticks', async () => {
  const app = await syncApp(openDb());
  await push(app, { habits: [habit('h-1')], habitCheckIns: [checkIn('h-1', '2026-12-02')] });
  await push(app, { habitCheckIns: [checkIn('h-1', '2026-12-02', { count: 0, updatedAt: '2026-12-03T00:00:00.000Z' })] });
  // An older device's stale "done" arrives late and loses.
  await push(app, { habitCheckIns: [checkIn('h-1', '2026-12-02', { count: 1, updatedAt: '2026-12-02T12:00:00.000Z' })] });
  assert.equal((await pull(app)).habitCheckIns[0].count, 0);
});

test('a malformed schedule reads as daily', async () => {
  const app = await syncApp(openDb());
  await push(app, { habits: [habit('h-1', { schedule: { kind: 'someday' } as never })] });
  assert.deepEqual((await pull(app)).habits[0].schedule, { kind: 'daily' });
});

test('retention purges a deleted habit with its check-ins', async () => {
  const db = openDb();
  const app = await syncApp(db);
  await push(app, {
    habits: [habit('h-1', { deletedAt: '2020-01-01T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z' })],
    habitCheckIns: [checkIn('h-1', '2026-12-02')],
  });
  runRetention(db);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM habits').get() as { n: number }).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM habit_check_ins').get() as { n: number }).n, 0);
});

test('erasing the household scrubs habits and deletes their dated history', async () => {
  const db = openDb();
  const app = await syncApp(db);
  await push(app, {
    habits: [habit('h-1', { name: 'Stretch', schedule: { kind: 'weekdays', days: [1, 3, 5] }, perDay: 3, archivedAt: '2026-12-05T00:00:00.000Z' })],
    habitCheckIns: [checkIn('h-1', '2026-12-02'), checkIn('h-1', '2026-12-03')],
  });
  eraseHousehold(db, OWNER_VIEWER, null, Date.parse('2026-12-10T00:00:00.000Z'));

  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM habit_check_ins').get() as { n: number }).n, 0);
  const row = db.prepare('SELECT * FROM habits WHERE id = ?').get('h-1') as Record<string, unknown>;
  assert.equal(row.name, '');
  assert.equal(row.color, '');
  assert.equal(row.schedule, '{"kind":"daily"}');
  assert.equal(row.per_day, 1);
  assert.equal(row.start_date, '1970-01-01');
  assert.equal(row.archived_at, null);
  assert.ok(row.deleted_at);

  const body = await pull(app);
  assert.equal(body.habitCheckIns.length, 0);
  assert.equal(body.habits.length, 1);
  assert.ok(body.habits[0].deletedAt);
  assert.equal(body.habits[0].name, '');

  // A device that missed the erasure can't push the history back.
  const res = await push(app, { habitCheckIns: [checkIn('h-1', '2026-12-04', { updatedAt: '2026-12-11T00:00:00.000Z' })] });
  assert.equal(res.json().habitCheckIns.length, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM habit_check_ins').get() as { n: number }).n, 0);
});

test('habit reminders are advertised', () => {
  assert.ok(SERVER_FEATURES.includes('habitReminders'));
});

test('habit reminder times round-trip, normalised', async () => {
  const app = await syncApp(openDb());
  await push(app, { habits: [habit('h-1', { reminderTimes: ['20:30', '07:00', '07:00', '25:00', 'soon'] })] });
  const body = await pull(app);
  assert.deepEqual(body.habits[0].reminderTimes, ['07:00', '20:30']);
});

test('a push without reminderTimes keeps the stored ones', async () => {
  const app = await syncApp(openDb());
  await push(app, { habits: [habit('h-1', { reminderTimes: ['08:00'] })] });
  // An older build renames the habit and knows nothing of reminders.
  await push(app, { habits: [habit('h-1', { name: 'Renamed', updatedAt: '2026-12-02T00:00:00.000Z' })] });
  let body = await pull(app);
  assert.equal(body.habits[0].name, 'Renamed');
  assert.deepEqual(body.habits[0].reminderTimes, ['08:00']);
  assert.equal(body.habits[0].smartReminder, false);
  // An empty list is sent on purpose, and clears them.
  await push(app, { habits: [habit('h-1', { reminderTimes: [], updatedAt: '2026-12-03T00:00:00.000Z' })] });
  body = await pull(app);
  assert.deepEqual(body.habits[0].reminderTimes, []);
});

test('smart reminders round-trip and survive a push that leaves them out', async () => {
  const app = await syncApp(openDb());
  await push(app, { habits: [habit('h-1', { smartReminder: true })] });
  assert.equal((await pull(app)).habits[0].smartReminder, true);
  await push(app, { habits: [habit('h-1', { name: 'Renamed', updatedAt: '2026-12-02T00:00:00.000Z' })] });
  assert.equal((await pull(app)).habits[0].smartReminder, true);
  await push(app, { habits: [habit('h-1', { smartReminder: false, updatedAt: '2026-12-03T00:00:00.000Z' })] });
  assert.equal((await pull(app)).habits[0].smartReminder, false);
});
