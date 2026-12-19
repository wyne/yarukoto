import { completedOn } from '../../data/retention';
import { isTrashed } from '../../data/selectors';
import type { Task } from '../../data/types';

/** Finished tasks it takes to rake one more ring around a month's stone. */
export const TASKS_PER_RING = 24;

/** The garden holds half a year: one stone for each month, oldest first. */
export const GARDEN_MONTHS = 6;

/** Rings past this still count, but the sand has no room to draw them apart. */
export const MAX_RINGS = 12;

export interface GardenMonth {
  /** `2026-12`, in the device's own calendar. */
  key: string;
  /** The first of that month, local time. */
  start: Date;
  count: number;
  rings: number;
  /** Rings raked by tasks finished today. Only the current month has any. */
  newRings: number;
  current: boolean;
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function ringsFor(count: number): number {
  return Math.min(MAX_RINGS, Math.floor(count / TASKS_PER_RING));
}

/**
 * Finished tasks, counted into the last `GARDEN_MONTHS` months up to and
 * including this one.
 *
 * Counts every finished task, not only the archived ones: the garden is the
 * record of work done, and a ring raked today should show today rather than a
 * fortnight later when its tasks age into the archive. Months before the first
 * finished task are left out, so a new garden starts with one stone instead of
 * five empty ones.
 */
export function gardenMonths(tasks: Task[], now: Date): GardenMonth[] {
  const months: GardenMonth[] = [];
  for (let back = GARDEN_MONTHS - 1; back >= 0; back--) {
    const start = new Date(now.getFullYear(), now.getMonth() - back, 1);
    months.push({ key: monthKey(start), start, count: 0, rings: 0, newRings: 0, current: back === 0 });
  }
  const byKey = new Map(months.map((m) => [m.key, m]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let todayCount = 0;
  for (const task of tasks) {
    if (isTrashed(task)) continue;
    const at = completedOn(task);
    if (!at) continue;
    const when = new Date(at);
    const month = byKey.get(monthKey(when));
    if (!month) continue;
    month.count++;
    if (month.current && when.getTime() >= today && when.getTime() <= now.getTime()) todayCount++;
  }
  for (const month of months) {
    month.rings = ringsFor(month.count);
    if (month.current) month.newRings = month.rings - ringsFor(month.count - todayCount);
  }
  const first = months.findIndex((m) => m.count > 0);
  return first < 0 ? [] : months.slice(first);
}
