import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { maxPhotoBytes, photoIdPattern, photoIds, photoMarkdown } from '@yarukoto/domain/notePhotos';
import type { Task } from '@yarukoto/domain/types';
import { taskVisibleSql, viewerParams, type Viewer } from './access';
import { viewerOf } from './viewer';

// The clients export baseline JPEGs. Bound both storage and decoded dimensions
// before another device can be asked to display one.
function validPhoto(bytes: Buffer): boolean {
  if (bytes.length > maxPhotoBytes || bytes.length < 16 ||
      bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
  let sized = false;
  for (let pos = 2; pos + 4 < bytes.length;) {
    if (bytes[pos++] !== 0xff) return false;
    const marker = bytes[pos++];
    const length = bytes.readUInt16BE(pos);
    if (length < 2 || pos + length > bytes.length) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      if (length < 8 || sized) return false;
      const height = bytes.readUInt16BE(pos + 3);
      const width = bytes.readUInt16BE(pos + 5);
      if (!height || !width || Math.max(height, width) > 1600) return false;
      sized = true;
    }
    if (marker === 0xda) return sized && pos + length < bytes.length - 2;
    pos += length;
  }
  return false;
}

interface PhotoKey { taskId: string; id: string }

export function registerNotePhotos(app: FastifyInstance, db: Database.Database): void {
  // A task created offline may not exist yet. Staging gives no read access
  // and no ability to modify an existing task or its photos.
  app.post<{ Body: PhotoKey & { jpeg: string } }>('/api/v1/note-photos', {
    bodyLimit: 3 * 1024 * 1024,
  }, async (request, reply) => {
    const viewer = viewerOf(request);
    if (viewer.kind !== 'user') return reply.code(403).send({ error: 'forbidden' });
    const { taskId, id, jpeg } = request.body ?? {};
    if (typeof taskId !== 'string' || !taskId || taskId.length > 512 || typeof id !== 'string' ||
        !photoIdPattern.test(id) || typeof jpeg !== 'string') return reply.code(400).send({ error: 'invalid_photo' });
    const existing = db.prepare(`SELECT ${taskVisibleSql(viewer)} AS visible FROM tasks WHERE id = @taskId`)
      .get({ ...viewerParams(viewer), taskId }) as { visible: number } | undefined;
    if (existing && !existing.visible) return reply.code(404).send({ error: 'not_found' });
    const bytes = Buffer.from(jpeg, 'base64');
    if (!validPhoto(bytes) || bytes.toString('base64') !== jpeg) return reply.code(400).send({ error: 'invalid_photo' });
    db.prepare(`INSERT INTO note_photo_uploads (user_id, task_id, id, jpeg, uploaded_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, task_id, id) DO UPDATE SET uploaded_at = excluded.uploaded_at`)
      .run(viewer.userId, taskId, id, bytes, new Date().toISOString());
    return { id };
  });

  app.get<{ Querystring: PhotoKey }>('/api/v1/note-photos', async (request, reply) => {
    const viewer = viewerOf(request);
    if (viewer.kind !== 'user') return reply.code(403).send({ error: 'forbidden' });
    const { taskId, id } = request.query;
    if (typeof taskId !== 'string' || typeof id !== 'string' || !photoIdPattern.test(id)) {
      return reply.code(400).send({ error: 'invalid_photo' });
    }
    const row = db.prepare(`SELECT p.jpeg FROM note_photos p JOIN tasks ON tasks.id = p.task_id
      WHERE p.task_id = @taskId AND p.id = @id AND p.detached_at IS NULL
      AND instr(tasks.notes, @marker) > 0 AND ${taskVisibleSql(viewer)}`)
      .get({ ...viewerParams(viewer), taskId, id, marker: photoMarkdown(id) }) as { jpeg: Buffer } | undefined;
    reply.header('Cache-Control', 'private, no-store');
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return { jpeg: row.jpeg.toString('base64') };
  });
}

// Called inside the sync transaction, only for a row that passed visibility
// checks and won the timestamp comparison. Retrying an upload is harmless.
export function attachPhotos(db: Database.Database, task: Task, viewer: Extract<Viewer, {kind: 'user'}>) {
  for (const id of photoIds(task.notes)) {
    const args = [viewer.userId, task.id, id];
    db.prepare(`INSERT OR IGNORE INTO note_photos(task_id, id, jpeg)
      SELECT task_id, id, jpeg FROM note_photo_uploads WHERE user_id = ? AND task_id = ? AND id = ?`).run(...args);
    db.prepare('DELETE FROM note_photo_uploads WHERE user_id = ? AND task_id = ? AND id = ?').run(...args);
  }
}

// A completed occurrence has its own visibility and retention lifetime.
export function copyOccurrencePhotos(db: Database.Database, task: Task, seriesId: string, viewer: Viewer) {
  for (const id of photoIds(task.notes)) {
    db.prepare(`INSERT OR IGNORE INTO note_photos(task_id, id, jpeg)
      SELECT @taskId, p.id, p.jpeg FROM note_photos p JOIN tasks ON tasks.id = p.task_id
      WHERE p.task_id = @seriesId AND p.id = @id AND p.detached_at IS NULL AND ${taskVisibleSql(viewer)}`)
      .run({ ...viewerParams(viewer), taskId: task.id, seriesId, id });
  }
}
