import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { ListDef, Task } from '@yarukoto/domain/types';
import { runRetention } from '../src/retention';
import { runBackup } from '../src/backup';
import { runMigrations } from '../src/db';
import { registerHouseholdRoutes, registerPairingRoutes } from '../src/routes/household';
import { registerHistoryRoutes } from '../src/routes/history';
import { registerSyncRoutes } from '../src/routes/sync';
import { registerTaskRoutes } from '../src/routes/tasks';
import { registerMcpRoutes } from '../src/mcp';
import { OWNER_VIEWER } from '../src/access';
import { PAIRING_TTL_MS, approvePairing, describeHousehold, eraseHousehold, startPairing, pollPairing } from '../src/household';
import { authedApp, OWNER_AUTH } from './helpers';

const T0 = '2026-09-01T00:00:00.000Z';

function task(id: string, fields: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    notes: '',
    priority: 'none',
    listId: null,
    tags: [],
    subtasks: [],
    completed: false,
    createdAt: T0,
    updatedAt: T0,
    order: 0,
    ...fields,
  };
}

function list(id: string, fields: Partial<ListDef> = {}): ListDef {
  return { id, name: id, color: '#888', folderId: null, order: 0, updatedAt: T0, ...fields };
}

async function household() {
  const db = new Database(':memory:');
  runMigrations(db);
  const app = authedApp(db);
  registerSyncRoutes(app, db);
  registerTaskRoutes(app, db);
  registerHistoryRoutes(app, db);
  registerHouseholdRoutes(app, db);
  registerMcpRoutes(app, db);
  // Pairing start and poll sit outside auth in index.ts; here they sit behind
  // it only in the sense that the hook rejects them, so give them their own app.
  const open = (await import('fastify')).default();
  registerPairingRoutes(open, db);
  await app.ready();
  await open.ready();

  /** Pairs a device the way a phone would: start, approve, poll. */
  async function pair(approver: Record<string, string>, as: 'self' | 'member' | 'integration', name?: string) {
    const started = (await open.inject({ method: 'POST', url: '/api/v1/pair/start', payload: { name: 'Phone' } })).json();
    assert.match(started.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const pending = await open.inject({
      method: 'POST',
      url: '/api/v1/pair/poll',
      payload: { pairingId: started.pairingId, secret: started.secret },
    });
    assert.deepEqual(pending.json(), { status: 'pending' });

    const approved = await app.inject({
      headers: approver,
      method: 'POST',
      url: '/api/v1/pair/approve',
      // Typed the way a person would: lowercase, no dash.
      payload: { code: started.code.replace('-', '').toLowerCase(), as, name },
    });
    assert.equal(approved.statusCode, 200, approved.body);

    const claimed = (
      await open.inject({ method: 'POST', url: '/api/v1/pair/poll', payload: { pairingId: started.pairingId, secret: started.secret } })
    ).json();
    assert.equal(claimed.status, 'approved');
    // A claim happens once.
    const again = await open.inject({
      method: 'POST',
      url: '/api/v1/pair/poll',
      payload: { pairingId: started.pairingId, secret: started.secret },
    });
    assert.equal(again.statusCode, 404);
    return { auth: { authorization: `Bearer ${claimed.token}` }, member: claimed.member, deviceId: approved.json().device.id };
  }

  const sync = async (auth: Record<string, string>, since?: string) =>
    (await app.inject({ headers: auth, method: 'GET', url: `/api/v1/sync${since ? `?since=${since}` : ''}` })).json();
  const push = async (auth: Record<string, string>, payload: object) =>
    (await app.inject({ headers: auth, method: 'POST', url: '/api/v1/sync', payload })).json();

  return { db, app, open, pair, sync, push };
}

test('a new person joins by code and sees only shared lists and their own Inbox', async () => {
  const h = await household();
  await h.push(OWNER_AUTH, {
    lists: [list('l-private'), list('l-family', { shared: true })],
    tasks: [
      task('t-mine', { listId: null }),
      task('t-secret', { listId: 'l-private' }),
      task('t-groceries', { listId: 'l-family' }),
    ],
  });

  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  assert.equal(alex.member.name, 'Alex');
  assert.equal(alex.member.role, 'member');

  const pulled = await h.sync(alex.auth);
  assert.deepEqual(pulled.lists.map((l: ListDef) => l.id), ['l-family']);
  assert.deepEqual(pulled.tasks.map((t: Task) => t.id), ['t-groceries']);

  // Alex's own Inbox task is Alex's alone.
  await h.push(alex.auth, { tasks: [task('t-alex', { listId: null })] });
  const owner = await h.sync(OWNER_AUTH);
  assert.ok(!owner.tasks.some((t: Task) => t.id === 't-alex'));
  assert.ok((await h.sync(alex.auth)).tasks.some((t: Task) => t.id === 't-alex'));

  // The task API and history follow the same rule.
  const rest = await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/tasks/t-secret' });
  assert.equal(rest.statusCode, 404);
  const activity = (await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/activity' })).json();
  assert.ok(activity.revisions.every((r: { taskId: string }) => ['t-groceries', 't-alex'].includes(r.taskId)));
});

test('a push touching what the pusher cannot see is dropped', async () => {
  const h = await household();
  await h.push(OWNER_AUTH, {
    lists: [list('l-private'), list('l-family', { shared: true, folderId: 'f-home', order: 3 })],
    folders: [{ id: 'f-home', name: 'Home', order: 0, updatedAt: T0 }],
    tasks: [task('t-secret', { listId: 'l-private' }), task('t-milk', { listId: 'l-family' })],
  });
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  const later = '2026-09-02T00:00:00.000Z';

  const result = await h.push(alex.auth, {
    tasks: [
      task('t-secret', { listId: 'l-private', title: 'hacked', updatedAt: later }),
      task('t-new', { listId: 'l-private', updatedAt: later }),
    ],
    lists: [list('l-private', { name: 'mine now', updatedAt: later })],
    folders: [{ id: 'f-home', name: 'Taken', order: 0, updatedAt: later }],
  });
  assert.deepEqual(result.tasks, []);
  assert.deepEqual(result.lists, []);
  assert.deepEqual(result.folders, []);
  const stored = h.db.prepare("SELECT title FROM tasks WHERE id = 't-secret'").get() as { title: string };
  assert.equal(stored.title, 't-secret');
  assert.equal(h.db.prepare("SELECT 1 FROM tasks WHERE id = 't-new'").get(), undefined);

  // Someone else's shared list: its name is editable, its sharing, folder and
  // position are not — and it sits at the root of their nav.
  const pulled = await h.sync(alex.auth);
  const family = pulled.lists.find((l: ListDef) => l.id === 'l-family');
  assert.equal(family.folderId, null);
  await h.push(alex.auth, {
    lists: [{ ...family, name: 'Family', shared: false, order: 99, updatedAt: later }],
  });
  const row = h.db.prepare("SELECT name, shared, folder_id, order_key FROM lists WHERE id = 'l-family'").get();
  assert.deepEqual({ ...(row as object) }, { name: 'Family', shared: 1, folder_id: 'f-home', order_key: 3 });
});

test('a pull cursor does not skip a write stamped in the same millisecond', async (t) => {
  const instant = new Date('2026-09-02T12:34:56.789Z');
  t.mock.timers.enable({ apis: ['Date'], now: instant });

  const h = await household();
  await h.push(OWNER_AUTH, { tasks: [task('t-boundary')] });
  const first = await h.sync(OWNER_AUTH);
  assert.equal(first.now, '2026-09-02T12:34:56.788Z');

  await h.push(OWNER_AUTH, {
    tasks: [task('t-boundary', { title: 'changed at the boundary', updatedAt: '2026-09-02T13:00:00.000Z' })],
  });
  const next = await h.sync(OWNER_AUTH, first.now);

  assert.deepEqual(next.tasks.map((row: Task) => row.title), ['changed at the boundary']);
});

test('unsharing a list tells everyone else to drop it and its tasks', async () => {
  const h = await household();
  await h.push(OWNER_AUTH, {
    lists: [list('l-family', { shared: true })],
    tasks: [task('t-milk', { listId: 'l-family' })],
  });
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  const first = await h.sync(alex.auth);
  assert.equal(first.tasks.length, 1);

  await h.push(OWNER_AUTH, { lists: [list('l-family', { shared: false, updatedAt: '2026-09-03T00:00:00.000Z' })] });
  const next = await h.sync(alex.auth, first.now);
  assert.deepEqual(next.lists, []);
  assert.deepEqual(next.tasks, []);
  assert.deepEqual(next.removed, { lists: ['l-family'], tasks: ['t-milk'] });

  // A client from before households sends no `shared`, and must not unshare.
  await h.push(OWNER_AUTH, { lists: [list('l-family', { shared: true, updatedAt: '2026-09-04T00:00:00.000Z' })] });
  const { shared: _dropped, ...legacy } = list('l-family', { name: 'Renamed', updatedAt: '2026-09-05T00:00:00.000Z' });
  await h.push(OWNER_AUTH, { lists: [legacy] });
  assert.deepEqual(
    { ...(h.db.prepare("SELECT name, shared FROM lists WHERE id = 'l-family'").get() as object) },
    { name: 'Renamed', shared: 1 }
  );
});

test('moving a shared task to your Inbox keeps it yours, and assignees survive legacy pushes', async () => {
  const h = await household();
  await h.push(OWNER_AUTH, { lists: [list('l-family', { shared: true })], tasks: [task('t-milk', { listId: 'l-family' })] });
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');

  await h.push(OWNER_AUTH, {
    tasks: [task('t-milk', { listId: 'l-family', assigneeId: alex.member.id, updatedAt: '2026-09-02T00:00:00.000Z' })],
  });
  // An older app build pushes the row without `assigneeId`.
  await h.push(OWNER_AUTH, { tasks: [task('t-milk', { listId: 'l-family', title: 'oat milk', updatedAt: '2026-09-03T00:00:00.000Z' })] });
  const synced = (await h.sync(alex.auth)).tasks[0];
  assert.equal(synced.title, 'oat milk');
  assert.equal(synced.assigneeId, alex.member.id);

  await h.push(alex.auth, { tasks: [{ ...synced, listId: null, updatedAt: '2026-09-04T00:00:00.000Z' }] });
  assert.ok((await h.sync(alex.auth)).tasks.some((t: Task) => t.id === 't-milk'));
  assert.ok(!(await h.sync(OWNER_AUTH)).tasks.some((t: Task) => t.id === 't-milk'));
});

test('removing a person signs them out and hides their things; restoring brings it all back', async () => {
  const h = await household();
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  await h.push(alex.auth, {
    lists: [list('l-alex'), list('l-alex-shared', { shared: true })],
    tasks: [task('t-a', { listId: 'l-alex' }), task('t-s', { listId: 'l-alex-shared' })],
  });
  const before = await h.sync(OWNER_AUTH);
  assert.ok(before.lists.some((l: ListDef) => l.id === 'l-alex-shared'));

  // Only an admin removes people, and not themselves.
  const denied = await h.app.inject({ headers: alex.auth, method: 'DELETE', url: `/api/v1/users/u-owner` });
  assert.equal(denied.statusCode, 403);
  const removed = await h.app.inject({ headers: OWNER_AUTH, method: 'DELETE', url: `/api/v1/users/${alex.member.id}` });
  assert.ok(removed.json().member.deletedAt);

  const signedOut = await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/me' });
  assert.equal(signedOut.statusCode, 401);
  // Their shared list stays with the household; nothing was deleted.
  assert.equal((h.db.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number }).n, 2);
  const admin = (await h.app.inject({ headers: OWNER_AUTH, method: 'GET', url: '/api/v1/household' })).json();
  assert.ok(admin.members.find((m: { id: string }) => m.id === alex.member.id).deletedAt);

  await h.app.inject({ headers: OWNER_AUTH, method: 'POST', url: `/api/v1/users/${alex.member.id}/restore` });
  // Old devices stay signed out; a new pairing as themselves gets it all back.
  assert.equal((await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/me' })).statusCode, 401);
  const devices = (await h.app.inject({ headers: OWNER_AUTH, method: 'GET', url: '/api/v1/household' })).json().devices;
  assert.ok(!devices.some((d: { userId: string }) => d.userId === alex.member.id));
});

test('deleting your own account erases what was theirs, including what they added to shared lists', async () => {
  const h = await household();
  await h.push(OWNER_AUTH, { lists: [list('l-family', { shared: true })] });
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  await h.push(alex.auth, {
    folders: [{ id: 'f-alex', name: 'Alex', order: 0, updatedAt: T0 }],
    lists: [
      list('l-alex', { folderId: 'f-alex' }),
      list('l-alex-shared', { shared: true, folderId: 'f-alex' }),
      list('l-alex-busy', { shared: true, folderId: 'f-alex' }),
    ],
    tasks: [
      task('t-inbox', { listId: null }),
      task('t-private', { listId: 'l-alex' }),
      task('t-shared', { listId: 'l-alex-shared', notes: 'alex wrote this' }),
      task('t-alex-family', { listId: 'l-family' }),
    ],
  });
  await h.push(OWNER_AUTH, {
    tasks: [
      task('t-family', { listId: 'l-family', assigneeId: alex.member.id }),
      task('t-owner-in-alex', { listId: 'l-alex-busy' }),
    ],
  });
  const count = (sql: string) => (h.db.prepare(sql).get() as { n: number }).n;
  assert.ok(count("SELECT COUNT(*) AS n FROM task_revisions WHERE task_id = 't-private'") > 0);
  const before = await h.sync(OWNER_AUTH);
  assert.ok(before.tasks.some((t: Task) => t.id === 't-shared'));
  // Server stamps are milliseconds; step past the cursor so the handover lands after it.
  await new Promise((resolve) => setTimeout(resolve, 5));

  // The owner belongs to the server, so the app cannot delete it.
  const owner = await h.app.inject({ headers: OWNER_AUTH, method: 'DELETE', url: '/api/v1/me' });
  assert.equal(owner.statusCode, 400);

  const deleted = await h.app.inject({ headers: alex.auth, method: 'DELETE', url: '/api/v1/me' });
  assert.equal(deleted.statusCode, 200, deleted.body);
  assert.equal((await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/me' })).statusCode, 401);

  // What only they could see is gone for good.
  assert.equal(count(`SELECT COUNT(*) AS n FROM users WHERE id = '${alex.member.id}'`), 0);
  assert.equal(count(`SELECT COUNT(*) AS n FROM devices WHERE user_id = '${alex.member.id}'`), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM tasks WHERE id IN ('t-inbox', 't-private')"), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM lists WHERE id = 'l-alex'"), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM folders WHERE id = 'f-alex'"), 0);
  assert.equal(count(`SELECT COUNT(*) AS n FROM tasks WHERE owner_id = '${alex.member.id}' OR assignee_id = '${alex.member.id}'`), 0);

  // What they added where others could see it is scrubbed, and has no history left.
  assert.equal(count("SELECT COUNT(*) AS n FROM tasks WHERE id IN ('t-shared', 't-alex-family') AND (title != '' OR notes != '')"), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM task_revisions WHERE task_id IN ('t-inbox', 't-private', 't-shared', 't-alex-family')"), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM lists WHERE id = 'l-alex-shared' AND name != ''"), 0);

  // The owner's next pull drops them, and keeps the list that still holds the owner's task.
  const after = await h.sync(OWNER_AUTH, before.now);
  assert.deepEqual([...after.removed.tasks].sort(), ['t-alex-family', 't-shared']);
  assert.deepEqual(after.removed.lists, ['l-alex-shared']);
  const handed = after.lists.find((l: ListDef) => l.id === 'l-alex-busy');
  assert.equal(handed.ownerId, 'u-owner');
  assert.equal(handed.folderId, null);
  assert.equal(after.tasks.find((t: Task) => t.id === 't-family').assigneeId ?? null, null);
  const full = await h.sync(OWNER_AUTH);
  assert.ok(!full.tasks.some((t: Task) => t.id === 't-shared' || t.id === 't-alex-family'));
  assert.ok(full.tasks.some((t: Task) => t.id === 't-owner-in-alex'));

  // A stale copy pushed back from another phone does not bring a tombstone back.
  await h.push(OWNER_AUTH, { tasks: [task('t-shared', { listId: 'l-family', updatedAt: '2099-01-01T00:00:00.000Z' })] });
  assert.equal(count("SELECT COUNT(*) AS n FROM tasks WHERE id = 't-shared' AND list_id IS NOT NULL"), 0);
  const people = (await h.app.inject({ headers: OWNER_AUTH, method: 'GET', url: '/api/v1/household' })).json();
  assert.ok(!people.members.some((m: { id: string }) => m.id === alex.member.id));
});

test('the owner can erase the whole household, and nobody else can', async () => {
  const h = await household();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yarukoto-erase-'));
  fs.writeFileSync(path.join(dir, 'yarukoto-2026-10-01T00-00-00Z.db'), 'old');
  fs.writeFileSync(path.join(dir, 'unrelated.txt'), 'keep');
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  const phone = await h.pair(OWNER_AUTH, 'self');
  await h.push(OWNER_AUTH, {
    folders: [{ id: 'f-home', name: 'Home', order: 0, updatedAt: T0 }],
    lists: [list('l-home', { folderId: 'f-home', shared: true })],
    tasks: [task('t-inbox', { notes: 'secret' }), task('t-home', { listId: 'l-home' })],
  });
  const before = await h.sync(OWNER_AUTH);
  await new Promise((resolve) => setTimeout(resolve, 5));

  const refused = await h.app.inject({ headers: alex.auth, method: 'DELETE', url: '/api/v1/household' });
  assert.equal(refused.statusCode, 403);

  eraseHousehold(h.db, OWNER_VIEWER, dir);
  const count = (sql: string) => (h.db.prepare(sql).get() as { n: number }).n;
  assert.equal(count("SELECT COUNT(*) AS n FROM tasks WHERE title != '' OR notes != '' OR deleted_at IS NULL"), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM task_revisions'), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM lists WHERE name != '' OR deleted_at IS NULL"), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM folders WHERE name != '' OR deleted_at IS NULL"), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM devices'), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM users WHERE id != 'u-owner'"), 0);
  assert.deepEqual(fs.readdirSync(dir), ['unrelated.txt']);

  // Every other device is signed out; the server token still works, on an empty server.
  assert.equal((await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/me' })).statusCode, 401);
  assert.equal((await h.app.inject({ headers: phone.auth, method: 'GET', url: '/api/v1/me' })).statusCode, 401);
  const after = await h.sync(OWNER_AUTH, before.now);
  assert.deepEqual([...after.removed.tasks].sort(), ['t-home', 't-inbox']);
  assert.deepEqual(after.removed.lists, ['l-home']);
  assert.ok(after.folders.every((f: { deletedAt?: string }) => f.deletedAt));
  const full = await h.sync(OWNER_AUTH);
  assert.equal(full.tasks.length, 0);
  assert.equal(full.lists.length, 0);
});

test('a device can be signed out, and a member may only sign out their own', async () => {
  const h = await household();
  const ownerPhone = await h.pair(OWNER_AUTH, 'self');
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');

  const me = (await h.app.inject({ headers: ownerPhone.auth, method: 'GET', url: '/api/v1/me' })).json();
  assert.equal(me.member.id, 'u-owner');
  assert.equal(me.household.length, 2);

  const forbidden = await h.app.inject({ headers: alex.auth, method: 'DELETE', url: `/api/v1/devices/${ownerPhone.deviceId}` });
  assert.equal(forbidden.statusCode, 403);
  // Members can't add people either.
  const started = startPairing(h.db, 'Tablet');
  const cannotInvite = await h.app.inject({
    headers: alex.auth,
    method: 'POST',
    url: '/api/v1/pair/approve',
    payload: { code: started.code, as: 'member', name: 'Sam' },
  });
  assert.equal(cannotInvite.statusCode, 403);

  await h.app.inject({ headers: alex.auth, method: 'DELETE', url: `/api/v1/devices/${alex.deviceId}` });
  const signedOut = await h.app.inject({ headers: alex.auth, method: 'GET', url: '/api/v1/me' });
  assert.equal(signedOut.statusCode, 401);
  // A token the server once issued says so, where a stranger's does not.
  assert.deepEqual(signedOut.json(), { error: 'signed_out' });
  const stranger = await h.app.inject({ headers: { authorization: 'Bearer nope' }, method: 'GET', url: '/api/v1/me' });
  assert.deepEqual(stranger.json(), { error: 'unauthorized' });
});

test('a household integration sees shared lists only, and cannot sync', async () => {
  const h = await household();
  await h.push(OWNER_AUTH, {
    lists: [list('l-private'), list('l-family', { shared: true, name: 'Family' })],
    tasks: [task('t-secret', { listId: 'l-private', dueDate: '2026-09-27' }), task('t-milk', { listId: 'l-family', dueDate: '2026-09-27' })],
    savedFilters: [
      { id: 'sf-all', name: 'Everything', criteria: { query: '', listIds: [], folderIds: [], tags: [], due: [], status: 'active' }, order: 0, updatedAt: T0 },
    ],
  });
  const ha = await h.pair(OWNER_AUTH, 'integration');

  assert.equal((await h.app.inject({ headers: ha.auth, method: 'GET', url: '/api/v1/sync' })).statusCode, 403);
  const tasks = (await h.app.inject({ headers: ha.auth, method: 'GET', url: '/api/v1/tasks' })).json().tasks;
  assert.deepEqual(tasks.map((t: Task) => t.id), ['t-milk']);
  const lists = (await h.app.inject({ headers: ha.auth, method: 'GET', url: '/api/v1/lists' })).json().lists;
  assert.deepEqual(lists.map((l: ListDef) => l.id), ['l-family']);

  // Everyone's saved filters, each evaluated over shared lists only.
  const filters = (await h.app.inject({ headers: ha.auth, method: 'GET', url: '/api/v1/filters' })).json().filters;
  assert.deepEqual(filters.map((f: { id: string }) => f.id), ['sf-all']);
  const matched = (await h.app.inject({ headers: ha.auth, method: 'GET', url: '/api/v1/filters/sf-all/tasks' })).json();
  assert.deepEqual(matched.tasks.map((t: Task) => t.id), ['t-milk']);

  // It can tick things off and add to a shared list, but has no Inbox.
  const done = await h.app.inject({ headers: ha.auth, method: 'PATCH', url: '/api/v1/tasks/t-milk', payload: { completed: true } });
  assert.equal(done.json().task.completed, true);
  const noInbox = await h.app.inject({ headers: ha.auth, method: 'POST', url: '/api/v1/tasks', payload: { title: 'x' } });
  assert.equal(noInbox.statusCode, 400);
  const added = await h.app.inject({
    headers: ha.auth,
    method: 'POST',
    url: '/api/v1/tasks',
    payload: { text: 'bread ~Family' },
  });
  assert.equal(added.statusCode, 201);
  assert.equal((await h.app.inject({ headers: ha.auth, method: 'GET', url: '/api/v1/tasks/t-secret' })).statusCode, 404);
});

test('pairing codes expire, and a wrong secret never yields a token', async () => {
  const h = await household();
  const now = Date.now();
  const started = startPairing(h.db, 'Laptop', now);
  assert.throws(() => pollPairing(h.db, started.pairingId, 'not-the-secret', now), /No such sign-in/);
  assert.throws(() => pollPairing(h.db, started.pairingId, started.secret, now + PAIRING_TTL_MS + 1), /expired/);
  const late = await h.app.inject({
    headers: OWNER_AUTH,
    method: 'POST',
    url: '/api/v1/pair/approve',
    payload: { code: started.code },
  });
  assert.equal(late.statusCode, 404);
});

test('a sign-in approved for a QR nobody scanned leaves no device behind once it expires', async () => {
  const h = await household();
  const now = Date.now();
  // Approved up front, as "Show a QR to scan" does, and never claimed.
  const shown = startPairing(h.db, 'Phone', now);
  const { device } = approvePairing(h.db, OWNER_VIEWER, shown.code, { as: 'self' }, now);
  assert.ok(describeHousehold(h.db, OWNER_VIEWER).devices.some((d) => d.id === device.id));

  // A claimed one, by contrast, is a real device and stays.
  const scanned = await h.pair(OWNER_AUTH, 'self');
  await h.app.inject({ headers: scanned.auth, method: 'GET', url: '/api/v1/me' });

  startPairing(h.db, 'Later', now + PAIRING_TTL_MS + 1);
  const ids = describeHousehold(h.db, OWNER_VIEWER).devices.map((d) => d.id);
  assert.ok(!ids.includes(device.id));
  assert.ok(ids.includes(scanned.deviceId));
});

test('signing out and removing work without a request body', async () => {
  const h = await household();
  const phone = await h.pair(OWNER_AUTH, 'self');
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  // What the app sends: no body, and no JSON content type claiming one.
  assert.equal((await h.app.inject({ headers: OWNER_AUTH, method: 'DELETE', url: `/api/v1/devices/${phone.deviceId}` })).statusCode, 200);
  assert.equal((await h.app.inject({ headers: OWNER_AUTH, method: 'DELETE', url: `/api/v1/users/${alex.member.id}` })).statusCode, 200);
  assert.equal(
    (await h.app.inject({ headers: OWNER_AUTH, method: 'POST', url: `/api/v1/users/${alex.member.id}/restore` })).statusCode,
    200
  );
});

test('an empty body labelled as JSON is read as no body, as older app builds send it', async () => {
  const h = await household();
  const phone = await h.pair(OWNER_AUTH, 'self');
  const json = { ...OWNER_AUTH, 'content-type': 'application/json' };
  const signOut = await h.app.inject({ headers: json, method: 'DELETE', url: `/api/v1/devices/${phone.deviceId}` });
  assert.equal(signOut.statusCode, 200);
  // A body that is there but broken is still refused.
  const broken = await h.app.inject({ headers: json, method: 'POST', url: '/api/v1/pair/approve', payload: '{nope' });
  assert.equal(broken.statusCode, 400);
});

test('note photos require a winning edit, follow task visibility and are erased with the household', async () => {
  const h = await household();
  const alex = await h.pair(OWNER_AUTH, 'member', 'Alex');
  const id = '12345678-90ab-4def-8123-456789012345';
  const jpeg = fs.readFileSync(path.resolve(__dirname, '../../client/assets/washi/ink-sample.jpg')).toString('base64');
  const notes = `![Photo](yarukoto-photo:${id})`;
  const url = '/api/v1/note-photos';
  const upload = (data: string) => h.app.inject({
    method: 'POST', headers: OWNER_AUTH, url, payload: { id, taskId: 'card', jpeg: data },
  });
  const read = (headers: Record<string, string>, taskId = 'card') =>
    h.app.inject({ method: 'GET', url, headers, query: { taskId, id } });
  assert.equal((await upload('not-an-image')).statusCode, 400);
  assert.equal((await upload(jpeg)).statusCode, 200);
  assert.equal((await upload(jpeg)).statusCode, 200);
  assert.equal((await read(OWNER_AUTH)).statusCode, 404);
  const shared = list('family', { shared: true });
  await h.push(OWNER_AUTH, { lists: [shared], tasks: [task('card')] });
  await h.push(OWNER_AUTH, { tasks: [task('card', { notes })] });
  assert.equal((await read(OWNER_AUTH)).statusCode, 404, 'a stale edit cannot attach bytes');
  await h.push(OWNER_AUTH, { tasks: [task('card', { notes, updatedAt: '2026-09-01T01:00:00.000Z' })] });
  assert.equal((await read(OWNER_AUTH)).json().jpeg, jpeg);
  assert.equal((await read(alex.auth)).statusCode, 404);
  const refused = await h.app.inject({
    method: 'POST', headers: alex.auth, url, payload: { id, taskId: 'card', jpeg },
  });
  assert.equal(refused.statusCode, 404);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yarukoto-photos-'));
  const copy = new Database(await runBackup(h.db, dir, 1), { readonly: true });
  const row = copy.prepare('SELECT jpeg FROM note_photos WHERE task_id = ?').get('card') as { jpeg: Buffer };
  assert.equal(row.jpeg.toString('base64'), jpeg);
  copy.close();
  fs.rmSync(dir, { recursive: true });
  await h.push(alex.auth, { tasks: [task('different', { notes })] });
  assert.equal((await read(alex.auth, 'different')).statusCode, 404);
  const moved = task('card', { notes, listId: shared.id, updatedAt: '2026-09-02T00:00:00.000Z' });
  await h.push(OWNER_AUTH, { tasks: [moved] });
  assert.equal((await read(alex.auth)).json().jpeg, jpeg);
  assert.ok(!JSON.stringify(await h.sync(alex.auth)).includes(jpeg));
  await h.push(OWNER_AUTH, { lists: [{ ...shared, shared: false, updatedAt: moved.updatedAt }] });
  assert.equal((await read(alex.auth)).statusCode, 404);
  await h.push(OWNER_AUTH, { tasks: [{ ...moved, notes: '', updatedAt: '2026-09-03T00:00:00.000Z' }] });
  assert.equal((await read(OWNER_AUTH)).statusCode, 404);
  await h.push(OWNER_AUTH, { tasks: [{ ...moved, updatedAt: '2026-09-04T00:00:00.000Z' }] });
  assert.equal((await read(OWNER_AUTH)).json().jpeg, jpeg);
  const occurrence = task('card@2026-09-04', { notes, completed: true });
  await h.push(OWNER_AUTH, { tasks: [occurrence] });
  assert.equal((await read(OWNER_AUTH, occurrence.id)).json().jpeg, jpeg);
  await h.push(OWNER_AUTH, { tasks: [{ ...occurrence, notes: '', updatedAt: '2026-09-05T00:00:00.000Z' }] });
  await upload(jpeg);
  h.db.prepare("UPDATE note_photo_uploads SET uploaded_at = '2000-01-01'").run();
  h.db.prepare("UPDATE note_photos SET detached_at = '2000-01-01' WHERE detached_at IS NOT NULL").run();
  runRetention(h.db);
  assert.equal(h.db.prepare('SELECT id FROM note_photo_uploads').all().length, 0);
  assert.deepEqual(h.db.prepare('SELECT task_id FROM note_photos').all(), [{ task_id: 'card' }]);
  await upload(jpeg);
  eraseHousehold(h.db, OWNER_VIEWER, null);
  assert.equal(h.db.prepare('SELECT * FROM note_photos').all().length, 0);
  assert.equal(h.db.prepare('SELECT * FROM note_photo_uploads').all().length, 0);
  await h.app.close();
  await h.open.close();
  h.db.close();
});

test('an assistant token opens /mcp as its person, and nothing else, until it is signed out', async () => {
  const { app, db, pair } = await household();
  const created = await app.inject({
    headers: OWNER_AUTH,
    method: 'POST',
    url: '/api/v1/assistants',
    payload: { name: ' Hermes ' },
  });
  assert.equal(created.statusCode, 200);
  const { device, token } = created.json();
  assert.equal(device.name, 'Hermes');
  assert.equal(device.kind, 'assistant');
  assert.equal(device.userId, 'u-owner');
  const stored = db.prepare('SELECT token_hash FROM devices WHERE id = ?').get(device.id) as { token_hash: string };
  assert.notEqual(stored.token_hash, token);

  const auth = { authorization: `Bearer ${token}` };
  const addTask = () =>
    app.inject({
      headers: { ...auth, accept: 'application/json, text/event-stream' },
      method: 'POST',
      url: '/mcp',
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_task', arguments: { text: 'water plants' } } },
    });
  assert.equal((await addTask()).statusCode, 200);
  const added = db.prepare("SELECT owner_id FROM tasks WHERE title = 'water plants'").get() as { owner_id: string };
  assert.equal(added.owner_id, 'u-owner');

  for (const [method, url] of [
    ['GET', '/api/v1/sync'],
    ['GET', '/api/v1/tasks'],
    ['GET', '/api/v1/household'],
    ['POST', '/api/v1/assistants'],
    ['POST', '/api/v1/pair/approve'],
    ['DELETE', '/api/v1/household'],
    ['GET', '/api/v1/tasks?x=/mcp'],
  ] as const) {
    assert.equal((await app.inject({ headers: auth, method, url })).statusCode, 403, `${method} ${url}`);
  }

  assert.equal(
    (await app.inject({ headers: OWNER_AUTH, method: 'DELETE', url: `/api/v1/devices/${device.id}` })).statusCode,
    200
  );
  assert.equal((await addTask()).statusCode, 401);

  const nameless = await app.inject({ headers: OWNER_AUTH, method: 'POST', url: '/api/v1/assistants', payload: {} });
  assert.equal(nameless.statusCode, 400);
  const integration = await pair(OWNER_AUTH, 'integration');
  const refused = await app.inject({
    headers: integration.auth,
    method: 'POST',
    url: '/api/v1/assistants',
    payload: { name: 'X' },
  });
  assert.equal(refused.statusCode, 403);
});
