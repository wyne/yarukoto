import { photoIds, photoIdPattern, maxPhotoBytes } from '@yarukoto/domain/notePhotos';
import type { Api } from './api';
import type { Task } from './types';
import { ApiError } from './api';
import { seriesIdOf } from './recurrence';
import { photoKeys, getPhoto, putPhoto, removePhotos } from './photoCache';

// Task ids come from the server. Keep file names opaque, including on
// case-insensitive filesystems. The UUID is unique within the task.
function prefix(scope: string, taskId: string) {
  const encoded = encodeURIComponent(taskId).replace(/[^a-z0-9]/g, c => '-' + c.charCodeAt(0).toString(16));
  return scope + '_' + encoded + '_';
}

// At cold start the snapshot is authoritative and there is no live undo
// history. Keep unsent photos referenced by that snapshot across restarts.
export async function prunePhotoCache(scope: string, tasks: Task[]) {
  const keep = new Set<string>();
  for (const task of tasks) {
    const series = seriesIdOf(task.id);
    for (const id of photoIds(task.notes)) {
      keep.add(prefix(scope, task.id) + id);
      // A completed copy that hasn't synced may still rely on its series' bytes.
      if (series) keep.add(prefix(scope, series) + id);
    }
  }
  for (const key of await photoKeys(scope + '_')) {
    if (!keep.has(key.replace(/_(pending|refused)$/, ''))) await removePhotos(key);
  }
}

export function forgetTaskPhotos(scope: string, id: string) {
  return removePhotos(prefix(scope, id));
}

export async function savePhoto(scope: string, taskId: string, id: string, jpeg: string) {
  if (!photoIdPattern.test(id) || !jpeg.startsWith('/9j/') || jpeg.length > 4 * Math.ceil(maxPhotoBytes / 3)) {
    throw new Error('Invalid photo');
  }
  return putPhoto(prefix(scope, taskId) + id + '_pending', jpeg);
}

async function localPhoto(key: string) {
  return await getPhoto(key + '_pending') ?? getPhoto(key);
}

export async function loadPhoto(scope: string, taskId: string, id: string, api?: Api) {
  const key = prefix(scope, taskId) + id;
  const series = seriesIdOf(taskId);
  const local = await localPhoto(key) ?? (series ? await localPhoto(prefix(scope, series) + id) : undefined);
  if (local) return local;
  if (!api) throw new Error('Photo unavailable');
  const { jpeg } = await api.downloadPhoto(taskId, id);
  await putPhoto(key, jpeg).catch(() => {});
  return jpeg;
}

const refusalListeners = new Set<() => void>();

export function onRefusedPhotosChange(listener: () => void) {
  refusalListeners.add(listener);
  return () => { refusalListeners.delete(listener); };
}

export async function hasRefusedPhoto(scope: string, taskId: string, notes: string) {
  for (const id of photoIds(notes)) if (await getPhoto(prefix(scope, taskId) + id + '_refused')) return true;
  return false;
}

/**
 * Whether the answer is about this photo, rather than the connection or the
 * server's health. Asking again with the same bytes gets the same answer: too
 * large for a proxy in front of the server, say.
 */
const isRefusal = (error: unknown) => error instanceof ApiError && [400, 403, 413, 415, 422].includes(error.status);

// Stage only new bytes. The regular outbox still owns retries, including
// after a restart or if the app closes between the upload and the task push.
//
// A refused photo doesn't hold its task back, or no edit to that task would
// ever sync. Its bytes stay pending here, so the next edit tries it again.
export async function stagePhotos(api: Api, scope: string, task: Task, supported: boolean) {
  const uploaded: string[] = [];
  const series = seriesIdOf(task.id);
  for (const id of photoIds(task.notes)) {
    const key = prefix(scope, task.id) + id;
    let jpeg = await getPhoto(key + '_pending');
    if (!jpeg && series && !(await getPhoto(key))) {
      // Completed before its series' photo was uploaded: the server has nothing
      // to copy yet, and may never if the series can't sync. Send its own.
      jpeg = await getPhoto(prefix(scope, series) + id + '_pending');
      if (jpeg) await putPhoto(key + '_pending', jpeg);
    }
    if (!jpeg) continue;
    if (!supported) return null;
    try {
      const result = await api.uploadPhoto(task.id, id, jpeg);
      if (result.id !== id) throw new Error('Photo upload was not acknowledged');
      uploaded.push(key);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      await putPhoto(key + '_refused', '1');
      refusalListeners.forEach(listener => listener());
    }
  }
  return uploaded;
}

export async function markUploaded(keys: string[]) {
  for (const key of keys) {
    const jpeg = await getPhoto(key + '_pending');
    if (!jpeg) continue;
    await putPhoto(key, jpeg);
    await removePhotos(key + '_pending');
    await removePhotos(key + '_refused');
  }
  if (keys.length) refusalListeners.forEach(listener => listener());
}
