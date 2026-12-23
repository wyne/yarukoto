import { photoIds, photoIdPattern, maxPhotoBytes } from '@yarukoto/domain/notePhotos';
import type { Api } from './api';
import type { Task } from './types';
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
    for (const id of photoIds(task.notes)) keep.add(prefix(scope, task.id) + id);
  }
  for (const key of await photoKeys(scope + '_')) {
    if (!keep.has(key.replace(/_pending$/, ''))) await removePhotos(key);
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

export async function loadPhoto(scope: string, taskId: string, id: string, api?: Api) {
  const key = prefix(scope, taskId) + id;
  const local = await getPhoto(key + '_pending') ?? await getPhoto(key);
  if (local) return local;
  if (!api) throw new Error('Photo unavailable');
  const { jpeg } = await api.downloadPhoto(taskId, id);
  await putPhoto(key, jpeg).catch(() => {});
  return jpeg;
}

// Stage only new bytes. The regular outbox still owns retries, including
// after a restart or if the app closes between the upload and the task push.
export async function stagePhotos(api: Api, scope: string, task: Task, supported: boolean) {
  const uploaded: string[] = [];
  for (const id of photoIds(task.notes)) {
    const key = prefix(scope, task.id) + id;
    const jpeg = await getPhoto(key + '_pending');
    if (!jpeg) continue;
    if (!supported) return null;
    const result = await api.uploadPhoto(task.id, id, jpeg);
    if (result.id !== id) throw new Error('Photo upload was not acknowledged');
    uploaded.push(key);
  }
  return uploaded;
}

export async function markUploaded(keys: string[]) {
  for (const key of keys) {
    const jpeg = await getPhoto(key + '_pending');
    if (!jpeg) continue;
    await putPhoto(key, jpeg);
    await removePhotos(key + '_pending');
  }
}
