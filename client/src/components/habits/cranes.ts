import { CheckInIndex, daySummary, periodBounds, shiftDate, weekStart } from '@yarukoto/domain/habits';
import { addMonths, fromISODate, toISODate } from '../../data/dateUtils';
import type { Habit } from '../../data/types';

// A date keeps its paper when an earlier check-in is corrected or synced.
const papers = ['jade', 'clay', 'river', 'jade', 'iris', 'rose', 'gold'] as const;
type Paper = (typeof papers)[number];

export function paperFor(date: string): Paper {
  const day = Number(date.slice(8));
  const month = Number(date.slice(5, 7));
  return papers[(day + 3 * month) % papers.length];
}

/** Keep the paper out of the edge-on part of the turn between check-ins. */
export function foldProgress(done: number, total: number): number {
  if (!total || !done) return 0;
  if (done >= total) return 1;
  const fraction = done / total;
  return fraction <= 0.5 ? 0.12 + 0.54 * fraction : 0.67 + 0.58 * (fraction - 0.5);
}

// Archiving ends a habit's schedule. Its earlier days still belong in the record.
export function historyOn(index: CheckInIndex, habits: readonly Habit[], date: string) {
  const then = habits.map((h) =>
    h.archivedAt && date < toISODate(new Date(h.archivedAt)) ? { ...h, archivedAt: undefined } : h
  );
  return daySummary(index, then, date);
}

export function craneWeek(index: CheckInIndex, habits: readonly Habit[], date: string, today: string) {
  const monday = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftDate(monday, i);
    return { date: day, perfect: day <= today && historyOn(index, habits, day).perfect };
  });
}

export function craneMonth(index: CheckInIndex, habits: readonly Habit[], month: string, today: string) {
  const { start, end } = periodBounds(month + '-01', 'month');
  const dates: string[] = [];
  for (let date = start; date <= end && date <= today; date = shiftDate(date, 1)) {
    if (historyOn(index, habits, date).perfect) dates.push(date);
  }
  return dates;
}

export function adjacentMonth(month: string, delta: number) {
  return toISODate(addMonths(fromISODate(month + '-01'), delta)).slice(0, 7);
}
