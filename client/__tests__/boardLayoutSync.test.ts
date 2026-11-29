import { Api, SyncBatch, SyncPush } from '../src/data/api';
import { Outbox, pushDirty } from '../src/data/sync';
import { SERVER_FEATURES, ServerFeature, ViewPref } from '../src/data/types';

const pref: ViewPref = {
  id: 'inbox',
  groupBy: 'priority',
  sortBy: 'manual',
  arrangements: {},
  layout: 'board',
  updatedAt: '2026-11-29T00:00:00.000Z',
};

async function push(features: readonly ServerFeature[]) {
  const sent: SyncPush[] = [];
  const empty: SyncBatch = { now: '', tasks: [], lists: [], folders: [], viewPrefs: [], savedFilters: [], removed: { tasks: [], lists: [] } };
  const api = {
    push: async (batch: SyncPush) => {
      sent.push(batch);
      return empty;
    },
  } as Partial<Api> as Api;
  await pushDirty(api, new Outbox([pref.id]), { tasks: [], lists: [], folders: [], viewPrefs: [pref], savedFilters: [] }, new Set(), features);
  return sent[0].viewPrefs?.[0];
}

test('a server that keeps board layouts is sent the layout', async () => {
  expect((await push(['boardLayout']))?.layout).toBe('board');
});

test('a server that has said it cannot is not sent the field, but still gets the rest of the view', async () => {
  const sent = await push(['household']);
  expect(sent).not.toHaveProperty('layout');
  expect(sent).toMatchObject({ groupBy: 'priority', sortBy: 'manual' });
});

test('an unknown server is sent the layout, since a strip cannot be undone', async () => {
  expect((await push(SERVER_FEATURES))?.layout).toBe('board');
});
