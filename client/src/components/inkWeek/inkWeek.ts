import type { CheckInIndex } from '@yarukoto/domain/habits';
import { shiftDate, weekStart } from '@yarukoto/domain/habits';
import { fromISODate, toISODate } from '../../data/dateUtils';
import type { Habit, Task } from '../../data/types';
import { craneWeek } from '../habits/cranes';

/** The weekday a seal names, Monday first: the day's kanji, as a hanko would carry it. */
const SEAL = ['月', '火', '水', '木', '金', '土', '日'];
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'long' });

/** The hour on Sunday from which the scroll may open by itself. */
export const EVENING_HOUR = 17;

export interface InkDay {
  date: string;
  done: number;
}

export interface InkWeek {
  /** The Monday the week starts on. */
  start: string;
  days: InkDay[];
  done: number;
  /** Index into `days` of the day that earned the seal, or -1 for a week with nothing done. */
  best: number;
  /** Days with at least one task done. */
  active: number;
  /** Perfect habit days, each of which folded a crane. */
  cranes: number;
  /** Open tasks due before today. */
  overdue: number;
  /** Open tasks due in the seven days after this week. */
  ahead: number;
}

/**
 * One week of finished tasks, Monday through Sunday, for the scroll that
 * closes it. A repeating task leaves a completed occurrence each time, so it
 * counts once for every time it was done, like any other task.
 */
export function inkWeek(
  tasks: readonly Task[],
  habits: readonly Habit[],
  index: CheckInIndex,
  today: string
): InkWeek {
  const start = weekStart(today);
  const days: InkDay[] = Array.from({ length: 7 }, (_, i) => ({ date: shiftDate(start, i), done: 0 }));
  const end = shiftDate(start, 6);
  const nextEnd = shiftDate(end, 7);
  let overdue = 0;
  let ahead = 0;
  for (const task of tasks) {
    if (task.deletedAt) continue;
    if (task.completed) {
      if (!task.completedAt) continue;
      const day = toISODate(new Date(task.completedAt));
      if (day >= start && day <= end) days[dayIndex(start, day)].done += 1;
    } else if (task.dueDate) {
      if (task.dueDate < today) overdue += 1;
      else if (task.dueDate > end && task.dueDate <= nextEnd) ahead += 1;
    }
  }
  let best = -1;
  days.forEach((day, i) => {
    if (day.done > 0 && (best === -1 || day.done > days[best].done)) best = i;
  });
  const cranes = habits.length ? craneWeek(index, habits as Habit[], today, today).filter((d) => d.perfect).length : 0;
  return {
    start,
    days,
    done: days.reduce((sum, d) => sum + d.done, 0),
    best,
    active: days.filter((d) => d.done > 0).length,
    cranes,
    overdue,
    ahead,
  };
}

function dayIndex(start: string, date: string): number {
  return Math.round((fromISODate(date).getTime() - fromISODate(start).getTime()) / 86_400_000);
}

/** Whether the scroll should open by itself now: Sunday evening, a week with something in it, not yet shown. */
export function inkWeekDue(now: Date, week: InkWeek, seen: string | null): boolean {
  return now.getDay() === 0 && now.getHours() >= EVENING_HOUR && week.done > 0 && seen !== week.start;
}

export function sealFor(week: InkWeek): string | null {
  return week.best === -1 ? null : SEAL[week.best];
}

export function headline(week: InkWeek): string {
  if (!week.done) return 'A quiet week.';
  if (week.active >= 6 && week.done >= 30) return 'A full week.';
  if (week.done >= 15) return 'A steady week.';
  return 'A gentle week.';
}

export function summary(week: InkWeek): string {
  if (week.best === -1) return 'Nothing checked off. Rest counts too.';
  const done = week.done === 1 ? 'One thing done.' : `${week.done} things done.`;
  if (week.active === 1) return `${done} All of it on ${weekday(week.days[week.best].date)}.`;
  return `${done} ${weekday(week.days[week.best].date)} carried it.`;
}

/** The line under the numbers: what is waiting, said plainly and without a push. */
export function outlook(week: InkWeek): string {
  const ahead = week.ahead === 0 ? 'Next week is open.'
    : week.ahead === 1 ? 'One task is waiting next week.'
    : `${week.ahead} tasks are waiting next week.`;
  const overdue = week.overdue === 0 ? 'Nothing is overdue.'
    : week.overdue === 1 ? 'One task is overdue.'
    : `${week.overdue} tasks are overdue.`;
  return `${ahead} ${overdue}`;
}

/** "Week 51 · Dec 14 – 20", in ISO week numbering, which also starts on Monday. */
export function weekLabel(start: string): string {
  const monday = fromISODate(start);
  const sunday = fromISODate(shiftDate(start, 6));
  const thursday = fromISODate(shiftDate(start, 3));
  const jan1 = new Date(thursday.getFullYear(), 0, 1);
  const week = Math.floor((thursday.getTime() - jan1.getTime()) / (7 * 86_400_000)) + 1;
  const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const range = monday.getMonth() === sunday.getMonth()
    ? `${short.format(monday)} – ${sunday.getDate()}`
    : `${short.format(monday)} – ${short.format(sunday)}`;
  return `Week ${week} · ${range}`;
}

export function weekday(date: string): string {
  return WEEKDAY.format(fromISODate(date));
}
