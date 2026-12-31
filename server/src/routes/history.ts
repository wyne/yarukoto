import { FastifyInstance } from 'fastify';
import Database from 'better-sqlite3';
import { ActivityDay, activityFilterOf, activityKinds } from '@yarukoto/domain/activity';
import { addDays, fromISODate, toISODate } from '@yarukoto/domain/dates';
import { taskVisibleSql, viewerParams } from '../access';
import { isoDayIn, isValidTimeZone } from '../clock';
import { env } from '../env';
import { viewerOf } from '../viewer';

// History is shown for tasks the viewer can see *now*. A revision is a snapshot
// of the whole task, so one recorded while a list was shared would otherwise
// keep showing it to someone after it was made private again.

export function registerHistoryRoutes(app: FastifyInstance, db: Database.Database): void {
  app.get<{ Querystring: { limit?: string; beforeId?: string } }>('/api/v1/activity', async (request, reply) => {
    const limit = Math.max(1, Math.min(200, Number(request.query.limit ?? 80) || 80));
    const beforeId = Math.max(0, Number(request.query.beforeId ?? 0) || 0);
    const viewer = viewerOf(request);
    const rows = db
      .prepare(
        `SELECT r.id, r.task_id, r.snapshot, r.op, r.recorded_at
         FROM task_revisions r JOIN tasks ON tasks.id = r.task_id
         WHERE (@beforeId = 0 OR r.id < @beforeId) AND ${taskVisibleSql(viewer)}
         ORDER BY r.id DESC
         LIMIT @limit`
      )
      .all({ ...viewerParams(viewer), beforeId, limit }) as {
        id: number;
        task_id: string;
        snapshot: string;
        op: string;
        recorded_at: string;
      }[];
    const previous = db.prepare(
      'SELECT snapshot FROM task_revisions WHERE task_id = ? AND id < ? ORDER BY id DESC LIMIT 1'
    );

    reply.send({
      revisions: rows.map((r) => {
        const prev = previous.get(r.task_id, r.id) as { snapshot: string } | undefined;
        return {
          id: r.id,
          taskId: r.task_id,
          task: JSON.parse(r.snapshot),
          previousTask: prev ? JSON.parse(prev.snapshot) : null,
          op: r.op,
          recordedAt: r.recorded_at,
        };
      }),
    });
  });

  // Counted here rather than in the app because the feed arrives a page at a time:
  // a graph of the pages loaded so far would show the oldest days as quiet when
  // they are only unread.
  app.get<{ Querystring: { days?: string; timeZone?: string } }>('/api/v1/activity/daily', async (request, reply) => {
    const count = Math.max(1, Math.min(90, Math.floor(Number(request.query.days ?? 30)) || 30));
    const timeZone = request.query.timeZone ?? env.timeZone;
    if (!isValidTimeZone(timeZone)) {
      return reply.code(400).send({ error: 'bad_request', message: `Unknown time zone ${timeZone}` });
    }
    const dayOf = isoDayIn(timeZone);
    const today = fromISODate(dayOf(new Date()));
    const days: ActivityDay[] = Array.from({ length: count }, (_, i) => ({
      date: toISODate(addDays(today, i - count + 1)),
      create: 0,
      edit: 0,
      complete: 0,
      delete: 0,
    }));
    const byDate = new Map(days.map((day) => [day.date, day]));

    const viewer = viewerOf(request);
    const rows = db
      .prepare(
        `SELECT r.snapshot, r.op, r.recorded_at,
           (SELECT p.snapshot FROM task_revisions p
            WHERE p.task_id = r.task_id AND p.id < r.id ORDER BY p.id DESC LIMIT 1) AS previous
         FROM task_revisions r JOIN tasks ON tasks.id = r.task_id
         WHERE ${taskVisibleSql(viewer)}
         ORDER BY r.id DESC`
      )
      .iterate(viewerParams(viewer)) as IterableIterator<{
        snapshot: string;
        op: string;
        recorded_at: string;
        previous: string | null;
      }>;
    // Ids and recorded_at both only go up, so the first revision older than the
    // window ends the walk and the rest of the table is never read.
    for (const r of rows) {
      const date = dayOf(new Date(r.recorded_at));
      if (date < days[0].date) break;
      const day = byDate.get(date);
      if (!day) continue;
      for (const kind of activityKinds(r.op, JSON.parse(r.snapshot), r.previous ? JSON.parse(r.previous) : null)) {
        day[activityFilterOf(kind)]++;
      }
    }
    return reply.send({ days });
  });

  app.get<{ Params: { id: string } }>('/api/v1/tasks/:id/history', async (request, reply) => {
    const viewer = viewerOf(request);
    const rows = db
      .prepare(
        `SELECT r.id, r.snapshot, r.op, r.recorded_at
         FROM task_revisions r JOIN tasks ON tasks.id = r.task_id
         WHERE r.task_id = @id AND ${taskVisibleSql(viewer)}
         ORDER BY r.id DESC`
      )
      .all({ ...viewerParams(viewer), id: request.params.id }) as {
        id: number;
        snapshot: string;
        op: string;
        recorded_at: string;
      }[];

    // Newest first, each with the one before it, which is the next row down: the
    // same shape as /activity, so the app reads both the same way. The oldest
    // kept revision has nothing before it once older ones have been pruned.
    const snapshots = rows.map((r) => JSON.parse(r.snapshot));
    reply.send({
      revisions: rows.map((r, i) => ({
        id: r.id,
        taskId: request.params.id,
        task: snapshots[i],
        previousTask: snapshots[i + 1] ?? null,
        op: r.op,
        recordedAt: r.recorded_at,
      })),
    });
  });
}
