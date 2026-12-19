import { shiftDate, weekStart } from '@yarukoto/domain/habits';
import type { Task } from '../../data/types';

/** Enough for the week strip and a little more, without the list growing for good. */
const KEEP_DAYS = 62;

/**
 * Today's place in the sealed days: in while the Agenda is clear and something
 * in it was finished, out again the moment a task comes back. Earlier days are
 * left as they were, so the record never rewrites a day already over.
 */
export function withToday(days: readonly string[], today: string, sealed: boolean): string[] {
  const others = days.filter((d) => d !== today && d < today);
  const next = sealed ? [...others, today] : others;
  next.sort();
  return next.slice(-KEEP_DAYS);
}

export interface SealDay {
  date: string;
  sealed: boolean;
  today: boolean;
  future: boolean;
}

/** The Monday-first week holding `today`, as the habits week strip reads it. */
export function sealWeek(days: readonly string[], today: string): SealDay[] {
  const set = new Set(days);
  const monday = weekStart(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(monday, i);
    return { date, sealed: date <= today && set.has(date), today: date === today, future: date > today };
  });
}

/** The task finished last, which the seal circles and strikes. */
export function lastFinished(done: readonly Task[]): Task | undefined {
  let last: Task | undefined;
  for (const task of done) {
    if (!task.completedAt) continue;
    if (!last || task.completedAt > last.completedAt!) last = task;
  }
  return last;
}
