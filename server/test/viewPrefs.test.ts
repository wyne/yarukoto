import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { SERVER_FEATURES, ViewPref } from '@yarukoto/domain/types';
import { runMigrations } from '../src/db';
import { registerSyncRoutes } from '../src/routes/sync';
import { authedApp, OWNER_AUTH } from './helpers';

function openApp() {
  const db = new Database(':memory:');
  runMigrations(db);
  const app = authedApp(db);
  registerSyncRoutes(app, db);
  return app;
}

function pref(updatedAt: string, fields: Partial<ViewPref> = {}): ViewPref {
  return { id: 'inbox', groupBy: 'priority', sortBy: 'manual', arrangements: {}, updatedAt, ...fields };
}

async function push(app: ReturnType<typeof openApp>, viewPref: ViewPref) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/sync', headers: OWNER_AUTH, payload: { viewPrefs: [viewPref] } });
  assert.equal(res.statusCode, 200);
}

async function pulled(app: ReturnType<typeof openApp>): Promise<ViewPref> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/sync', headers: OWNER_AUTH });
  assert.equal(res.statusCode, 200);
  return res.json().viewPrefs.find((p: ViewPref) => p.id === 'inbox');
}

test('the board layout is advertised', () => {
  assert.ok(SERVER_FEATURES.includes('boardLayout'));
});

test('a view keeps the layout it was pushed with', async () => {
  const app = openApp();
  await push(app, pref('2026-11-01T00:00:00.000Z', { layout: 'board' }));
  assert.equal((await pulled(app)).layout, 'board');
  await app.close();
});

test('a view never pushed with a layout is a list', async () => {
  const app = openApp();
  await push(app, pref('2026-11-01T00:00:00.000Z'));
  assert.equal((await pulled(app)).layout, 'list');
  await app.close();
});

test('a push without a layout keeps the stored one', async () => {
  // What a build from before boards sends when it changes the view's sort.
  const app = openApp();
  await push(app, pref('2026-11-01T00:00:00.000Z', { layout: 'board' }));
  await push(app, pref('2026-11-02T00:00:00.000Z', { sortBy: 'title' }));
  const stored = await pulled(app);
  assert.equal(stored.sortBy, 'title');
  assert.equal(stored.layout, 'board');
  await app.close();
});

test('a newer push can turn a board back into a list', async () => {
  const app = openApp();
  await push(app, pref('2026-11-01T00:00:00.000Z', { layout: 'board' }));
  await push(app, pref('2026-11-02T00:00:00.000Z', { layout: 'list' }));
  assert.equal((await pulled(app)).layout, 'list');
  await app.close();
});

test('an unknown layout reads back as a list', async () => {
  const app = openApp();
  await push(app, pref('2026-11-01T00:00:00.000Z', { layout: 'spiral' as ViewPref['layout'] }));
  assert.equal((await pulled(app)).layout, 'list');
  await app.close();
});
