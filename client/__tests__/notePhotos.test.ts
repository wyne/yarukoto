import { photoMarkdown } from '@yarukoto/domain/notePhotos';
import { hasRefusedPhoto, loadPhoto, savePhoto, prunePhotoCache } from '../src/data/notePhotos';
import { readNote, writeNote } from '../src/data/noteDocument';
import { Outbox, pushDirty } from '../src/data/sync';
import { ApiError, type Api, type SyncPush } from '../src/data/api';
import type { Task } from '../src/data/types';

const mockFiles = new Map<string, string>();
jest.mock('../src/data/photoCache', () => ({
  putPhoto: async (key: string, value: string) => mockFiles.set(key, value),
  getPhoto: async (key: string) => mockFiles.get(key),
  photoKeys: async (prefix: string) => [...mockFiles.keys()].filter(key => key.startsWith(prefix)),
  removePhotos: async (prefix: string) => {
    for (const key of mockFiles.keys()) if (key.startsWith(prefix)) mockFiles.delete(key);
  },
}));

const id = '12345678-90ab-4def-8123-456789012345';
const jpeg = '/9j/AA==';
const marker = photoMarkdown(id);
const card = { id: 'card', notes: marker } as Task;
const other = { id: 'other', notes: 'text' } as Task;
const state = { tasks: [card, other], lists: [], folders: [], viewPrefs: [], savedFilters: [] };
const scope = () => 'session';

beforeEach(() => mockFiles.clear());

test('only actual task photo markers become editable photos, and an inline move preserves Markdown', () => {
  const literal = '`' + marker + '` ![Photo](https://example.com/test)';
  const doc = readNote(marker + '__after__ ' + literal);
  const photos = doc.runs.filter(run => run.photoId);
  expect(photos).toHaveLength(1);
  expect(photos[0].photoId).toBe(id);
  expect(writeNote(doc, [...doc.runs.slice(1), photos[0]])).toBe('__after__ ' + literal + marker);
});

test('pending photos survive an unsupported server and a failed upload, then upload before their task', async () => {
  await savePhoto(scope(), card.id, id, jpeg);
  const outbox = new Outbox([card.id, other.id]);
  const uploadPhoto = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id });
  const push = jest.fn(async (batch: SyncPush) => batch);
  const api = { uploadPhoto, push } as unknown as Api;
  await pushDirty(api, outbox, state, new Set(), [], scope);
  expect(uploadPhoto).not.toHaveBeenCalled();
  expect(push.mock.calls[0][0].tasks).toEqual([other]);
  expect(outbox.toArray()).toEqual([card.id]);
  await pushDirty(api, outbox, state, new Set(), ['notePhotos'], scope);
  expect(outbox.has(card.id)).toBe(true);
  expect(push).toHaveBeenCalledTimes(1);
  await pushDirty(api, outbox, state, new Set(), undefined, scope);
  expect(uploadPhoto).toHaveBeenCalledWith(card.id, id, jpeg);
  expect(uploadPhoto.mock.invocationCallOrder[1]).toBeLessThan(push.mock.invocationCallOrder[1]);
  expect(JSON.stringify(push.mock.calls)).not.toContain(jpeg);
  expect(outbox.size).toBe(0);
  outbox.mark([card.id]);
  await pushDirty(api, outbox, state, new Set(), ['notePhotos'], scope);
  expect(uploadPhoto).toHaveBeenCalledTimes(2);
  await expect(loadPhoto(scope(), card.id, id)).resolves.toBe(jpeg);
});

test('a failed task push keeps staged bytes for retry and an edit in flight stays dirty', async () => {
  await savePhoto(scope(), card.id, id, jpeg);
  const outbox = new Outbox([card.id]);
  const uploadPhoto = jest.fn(async () => ({ id }));
  const push = jest.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => {
    outbox.mark([card.id]);
    return { tasks: [card] };
  });
  const api = { uploadPhoto, push } as unknown as Api;
  await expect(pushDirty(api, outbox, state, new Set(), ['notePhotos'], scope)).rejects.toThrow('offline');
  await pushDirty(api, outbox, state, new Set(), ['notePhotos'], scope);
  expect(uploadPhoto).toHaveBeenCalledTimes(2);
  expect(outbox.has(card.id)).toBe(true);
});

test('cache access is task and session scoped and pruning keeps referenced offline photos', async () => {
  await savePhoto(scope(), card.id, id, jpeg);
  await expect(loadPhoto(scope(), other.id, id)).rejects.toThrow();
  await expect(loadPhoto('another', card.id, id)).rejects.toThrow();
  await prunePhotoCache(scope(), [card]);
  await expect(loadPhoto(scope(), card.id, id)).resolves.toBe(jpeg);
  await prunePhotoCache(scope(), []);
  expect(mockFiles.size).toBe(0);
});

test('a refused photo is kept and reported while its task still syncs, and the next edit tries again', async () => {
  await savePhoto(scope(), card.id, id, jpeg);
  const outbox = new Outbox([card.id]);
  const uploadPhoto = jest.fn().mockRejectedValueOnce(new ApiError(413, 'Too large')).mockResolvedValue({ id });
  const push = jest.fn(async (batch: SyncPush) => batch);
  const api = { uploadPhoto, push } as unknown as Api;
  await pushDirty(api, outbox, state, new Set(), ['notePhotos'], scope);
  expect(push.mock.calls[0][0].tasks).toEqual([card]);
  expect(outbox.size).toBe(0);
  expect(await hasRefusedPhoto(scope(), card.id, marker)).toBe(true);
  await prunePhotoCache(scope(), [card]);
  expect(await hasRefusedPhoto(scope(), card.id, marker)).toBe(true);
  await expect(loadPhoto(scope(), card.id, id)).resolves.toBe(jpeg);
  outbox.mark([card.id]);
  await pushDirty(api, outbox, state, new Set(), ['notePhotos'], scope);
  expect(uploadPhoto).toHaveBeenCalledTimes(2);
  expect(await hasRefusedPhoto(scope(), card.id, marker)).toBe(false);
});

test('a server error is not a refusal, so the task waits with its photo', async () => {
  await savePhoto(scope(), card.id, id, jpeg);
  const outbox = new Outbox([card.id]);
  const uploadPhoto = jest.fn().mockRejectedValue(new ApiError(503, 'Unavailable'));
  const push = jest.fn();
  await pushDirty({ uploadPhoto, push } as unknown as Api, outbox, state, new Set(), ['notePhotos'], scope);
  expect(push).not.toHaveBeenCalled();
  expect(outbox.has(card.id)).toBe(true);
  expect(await hasRefusedPhoto(scope(), card.id, marker)).toBe(false);
});

test('a completed repeat shows and uploads its photo even when its series cannot sync', async () => {
  await savePhoto(scope(), card.id, id, jpeg);
  const done = { id: 'card@2026-09-04', notes: marker, completed: true } as Task;
  await expect(loadPhoto(scope(), done.id, id)).resolves.toBe(jpeg);
  // Pruning keeps the series' bytes for as long as the copy may need them.
  await prunePhotoCache(scope(), [done]);
  await expect(loadPhoto(scope(), done.id, id)).resolves.toBe(jpeg);
  const outbox = new Outbox([card.id, done.id]);
  const uploadPhoto = jest.fn(async (taskId: string) => {
    if (taskId === card.id) throw new Error('offline');
    return { id };
  });
  const push = jest.fn(async (batch: SyncPush) => batch);
  const api = { uploadPhoto, push } as unknown as Api;
  await pushDirty(api, outbox, { ...state, tasks: [card, done] }, new Set(), ['notePhotos'], scope);
  expect(uploadPhoto).toHaveBeenCalledWith(done.id, id, jpeg);
  expect(push.mock.calls[0][0].tasks).toEqual([done]);
  expect(outbox.toArray()).toEqual([card.id]);
});
