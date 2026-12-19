import { addDays, fromISODate, toISODate } from './dates';
import type { Habit, HabitCheckIn, HabitSchedule } from './types';

/**
 * Everything a habit's history means, worked out from its check-ins.
 *
 * Nothing here is stored: streaks, what is due and how a day reads are derived
 * on every device from the same records, so they can never disagree with the
 * history they describe. Dates are ISO strings in the person's own wall-clock
 * days throughout.
 */

export const habitCheckInId = (habitId: string, date: string): string => `hc:${habitId}:${date}`;

/** Check-in counts by habit, then by date. Built once per render, read many times. */
export type CheckInIndex = Map<string, Map<string, number>>;

export function indexCheckIns(checkIns: readonly HabitCheckIn[]): CheckInIndex {
  const index: CheckInIndex = new Map();
  for (const c of checkIns) {
    if (c.deletedAt || c.count <= 0) continue;
    let days = index.get(c.habitId);
    if (!days) index.set(c.habitId, (days = new Map()));
    days.set(c.date, c.count);
  }
  return index;
}

export function countOn(index: CheckInIndex, habitId: string, date: string): number {
  return index.get(habitId)?.get(date) ?? 0;
}

const perDayOf = (habit: Habit) => Math.max(1, habit.perDay || 1);

export function doneOn(index: CheckInIndex, habit: Habit, date: string): boolean {
  return countOn(index, habit.id, date) >= perDayOf(habit);
}

/** Days the habit was done, oldest first. */
function doneDates(index: CheckInIndex, habit: Habit, until: string): string[] {
  const days = index.get(habit.id);
  if (!days) return [];
  const goal = perDayOf(habit);
  return [...days.entries()]
    .filter(([date, count]) => count >= goal && date >= habit.startDate && date <= until)
    .map(([date]) => date)
    .sort();
}

export const shiftDate = (date: string, days: number): string => toISODate(addDays(fromISODate(date), days));

function daysBetween(from: string, to: string): number {
  // Rounded: a span across a daylight-saving change is 23 or 25 hours a day.
  return Math.round((fromISODate(to).getTime() - fromISODate(from).getTime()) / 86_400_000);
}

const weekday = (date: string) => fromISODate(date).getDay();

/** The Monday that starts the week holding `date`. */
export function weekStart(date: string): string {
  return shiftDate(date, -((weekday(date) + 6) % 7));
}

export function periodBounds(date: string, period: 'week' | 'month'): { start: string; end: string } {
  if (period === 'week') {
    const start = weekStart(date);
    return { start, end: shiftDate(start, 6) };
  }
  const d = fromISODate(date);
  return {
    start: toISODate(new Date(d.getFullYear(), d.getMonth(), 1)),
    end: toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
  };
}

function intervalDays(schedule: Extract<HabitSchedule, { kind: 'interval' }>): number {
  return Math.max(1, schedule.every) * (schedule.unit === 'week' ? 7 : 1);
}

/** For a fixed-day habit, whether `date` is one of its days. */
function scheduledOn(schedule: HabitSchedule, date: string): boolean {
  if (schedule.kind === 'daily') return true;
  if (schedule.kind === 'weekdays') return schedule.days.includes(weekday(date));
  return false;
}

/** Days within a period, up to and including `until`, on which the habit was done. */
function doneInPeriod(index: CheckInIndex, habit: Habit, start: string, until: string): number {
  const days = index.get(habit.id);
  if (!days) return 0;
  const goal = perDayOf(habit);
  let n = 0;
  for (const [date, count] of days) {
    if (date >= start && date <= until && date >= habit.startDate && count >= goal) n++;
  }
  return n;
}

/**
 * When an interval habit is next due, as of the morning of `date`: the last
 * time it was done before that day, plus the interval. Never done counts from
 * the start date, which is due on the day itself.
 */
function intervalDueAsOf(index: CheckInIndex, habit: Habit, date: string): string {
  const schedule = habit.schedule as Extract<HabitSchedule, { kind: 'interval' }>;
  const before = doneDates(index, habit, shiftDate(date, -1));
  const last = before[before.length - 1];
  return last ? shiftDate(last, intervalDays(schedule)) : habit.startDate;
}

/**
 * How one cell of the grid reads.
 *
 * - `done` / `partial`: checked in, fully or part of the way to `perDay`.
 * - `due`: asked for today and not yet done. `late`: an interval habit past due.
 * - `missed`: a past day the habit asked for and didn't get.
 * - `off`: a fixed-day habit's day off; never breaks a streak.
 * - `covered`: an earlier check-in already answers for this day — inside an
 *   interval, or in a period whose target is met.
 * - `open`: a period habit's day that may count but needn't.
 * - `none`: before the habit started, or in the future.
 */
export type HabitDayState = 'done' | 'partial' | 'due' | 'late' | 'missed' | 'off' | 'covered' | 'open' | 'none';

export function habitDayState(index: CheckInIndex, habit: Habit, date: string, today: string): HabitDayState {
  if (date < habit.startDate || date > today) return 'none';
  const count = countOn(index, habit.id, date);
  if (count >= perDayOf(habit)) return 'done';
  if (count > 0) return 'partial';
  const { schedule } = habit;
  switch (schedule.kind) {
    case 'daily':
    case 'weekdays':
      if (!scheduledOn(schedule, date)) return 'off';
      return date === today ? 'due' : 'missed';
    case 'interval': {
      const due = intervalDueAsOf(index, habit, date);
      if (date < due) return 'covered';
      if (date === today) return date === due ? 'due' : 'late';
      return 'missed';
    }
    case 'perPeriod': {
      const { start, end } = periodBounds(date, schedule.period);
      // Met over the whole period so far, today's count included: the rest of it is free.
      return doneInPeriod(index, habit, start, end < today ? end : today) >= schedule.times ? 'covered' : 'open';
    }
  }
}

export interface PeriodProgress {
  done: number;
  target: number;
  period: 'week' | 'month';
  /** Days left in the period, today included. */
  daysLeft: number;
}

export function periodProgress(index: CheckInIndex, habit: Habit, today: string): PeriodProgress | null {
  if (habit.schedule.kind !== 'perPeriod') return null;
  const { period, times } = habit.schedule;
  const { start, end } = periodBounds(today, period);
  return { done: doneInPeriod(index, habit, start, today), target: times, period, daysLeft: daysBetween(today, end) + 1 };
}

/**
 * Whether the habit is asked for on `date` — what the day's ring counts.
 *
 * A habit done that day always counts, so checking off something optional
 * fills the ring rather than leaving it as it was. A period habit ("3 times a
 * week") only counts on a day it can no longer skip: when the times still
 * needed are as many as the days left. Before then any day will do, so not
 * doing it today is no miss, and doesn't cost the day its perfect mark.
 */
export function askedOn(index: CheckInIndex, habit: Habit, date: string): boolean {
  if (habit.archivedAt || habit.deletedAt || date < habit.startDate) return false;
  if (countOn(index, habit.id, date) > 0) return true;
  const { schedule } = habit;
  switch (schedule.kind) {
    case 'daily':
    case 'weekdays':
      return scheduledOn(schedule, date);
    case 'interval':
      return date >= intervalDueAsOf(index, habit, date);
    case 'perPeriod': {
      const { start, end } = periodBounds(date, schedule.period);
      const needed = schedule.times - doneInPeriod(index, habit, start, shiftDate(date, -1));
      return needed > 0 && needed >= daysBetween(date, end) + 1;
    }
  }
}

export type StreakUnit = 'day' | 'time' | 'week' | 'month';

export interface Streak {
  current: number;
  best: number;
  unit: StreakUnit;
}

/**
 * Current and best runs.
 *
 * Fixed-day habits count their days, and today only breaks a run once it is
 * over. Intervals count check-ins that each came on time. Period habits count
 * weeks or months that met the target, with the current one not counted
 * against the run until it ends.
 */
export function habitStreak(index: CheckInIndex, habit: Habit, today: string): Streak {
  const { schedule } = habit;
  if (schedule.kind === 'daily' || schedule.kind === 'weekdays') {
    let run = 0;
    let best = 0;
    // Bounded: a start date years back is a few thousand steps at most.
    for (let d = habit.startDate; d <= today; d = shiftDate(d, 1)) {
      if (!scheduledOn(schedule, d)) continue;
      if (doneOn(index, habit, d)) best = Math.max(best, ++run);
      else if (d < today) run = 0;
    }
    return { current: run, best, unit: schedule.kind === 'daily' ? 'day' : 'time' };
  }
  if (schedule.kind === 'interval') {
    const gap = intervalDays(schedule);
    const dates = doneDates(index, habit, today);
    let run = 0;
    let best = 0;
    let previous: string | undefined;
    for (const d of dates) {
      run = previous && daysBetween(previous, d) <= gap ? run + 1 : 1;
      best = Math.max(best, run);
      previous = d;
    }
    // A run that has gone past due is over, even before the next check-in says so.
    const current = previous && daysBetween(previous, today) <= gap ? run : 0;
    return { current, best, unit: 'time' };
  }
  const { period, times } = schedule;
  let run = 0;
  let best = 0;
  const currentStart = periodBounds(today, period).start;
  for (let start = periodBounds(habit.startDate, period).start; start <= currentStart; ) {
    const { end } = periodBounds(start, period);
    const met = doneInPeriod(index, habit, start, end < today ? end : today) >= times;
    if (met) best = Math.max(best, ++run);
    else if (start < currentStart) run = 0;
    start = shiftDate(end, 1);
  }
  return { current: run, best, unit: period };
}

/** "12 days", "1 week", "3 in a row". */
export function streakLabel(streak: Pick<Streak, 'current' | 'unit'>, n = streak.current): string {
  if (streak.unit === 'time') return `${n} in a row`;
  return `${n} ${streak.unit}${n === 1 ? '' : 's'}`;
}

/** "12-day streak", "3-week streak", "4 in a row" — the streak as a sentence says it. */
export function streakPhrase(streak: Pick<Streak, 'current' | 'unit'>): string {
  if (streak.unit === 'time') return `${streak.current} in a row`;
  return `${streak.current}-${streak.unit} streak`;
}

/** Every day done, across every habit. */
export function craneCount(index: CheckInIndex, habits: readonly Habit[]): number {
  let n = 0;
  for (const habit of habits) {
    if (habit.deletedAt) continue;
    const goal = perDayOf(habit);
    for (const [date, count] of index.get(habit.id) ?? []) {
      if (count >= goal && date >= habit.startDate) n++;
    }
  }
  return n;
}

export interface DaySummary {
  /** Habits asked for that day, in their order. */
  asked: Habit[];
  done: number;
  perfect: boolean;
}

export function daySummary(index: CheckInIndex, habits: readonly Habit[], date: string): DaySummary {
  const asked = habits.filter((h) => askedOn(index, h, date));
  const done = asked.filter((h) => doneOn(index, h, date)).length;
  return { asked, done, perfect: asked.length > 0 && done === asked.length };
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** How the schedule reads under the habit's name: "Every 3 days", "Mon · Wed · Fri". */
export function scheduleLabel(habit: Pick<Habit, 'schedule' | 'perDay'>): string {
  const { schedule } = habit;
  let label: string;
  switch (schedule.kind) {
    case 'daily':
      label = 'Every day';
      break;
    case 'weekdays': {
      const days = [...schedule.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      label =
        days.length === 7
          ? 'Every day'
          : days.join() === '1,2,3,4,5'
            ? 'Weekdays'
            : days.join() === '6,0'
              ? 'Weekends'
              : days.map((d) => WEEKDAY_SHORT[d]).join(' · ');
      break;
    }
    case 'interval':
      label =
        schedule.every === 1
          ? schedule.unit === 'day'
            ? 'Every day'
            : 'Once a week'
          : `Every ${schedule.every} ${schedule.unit}s`;
      break;
    case 'perPeriod':
      label =
        schedule.times === 1
          ? `Once a ${schedule.period}`
          : schedule.times === 2
            ? `Twice a ${schedule.period}`
            : `${schedule.times} times a ${schedule.period}`;
      break;
  }
  return habit.perDay > 1 ? `${label} · ${habit.perDay} a day` : label;
}

/** When an interval habit is next due after today's state, for "due Tue 22". */
export function nextDue(index: CheckInIndex, habit: Habit, today: string): string | null {
  if (habit.schedule.kind !== 'interval') return null;
  const done = doneDates(index, habit, today);
  const last = done[done.length - 1];
  return last ? shiftDate(last, intervalDays(habit.schedule)) : habit.startDate;
}

/** At most this many reminders a day: enough for "morning and evening", short of a nag. */
export const MAX_HABIT_REMINDERS = 4;

const REMINDER_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Reminder times a client can always use: valid 'HH:mm', each once, in order,
 * and no more than MAX_HABIT_REMINDERS. Anything else from another build or a
 * hand-edited row is dropped rather than guessed at.
 */
export function normalizeReminderTimes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const times = value.filter((t): t is string => typeof t === 'string' && REMINDER_TIME.test(t));
  return [...new Set(times)].sort().slice(0, MAX_HABIT_REMINDERS);
}

/**
 * Whether a day still wants a reminder, as far as the check-ins known now can
 * tell. Read for today and the days after it when reminders are scheduled.
 *
 * A day already done never reminds. Past that it follows the schedule, but
 * kinder than `askedOn` for period habits: "3 times a week" reminds on every
 * day of the week until the three are in, since any day will do and the
 * reminder is how the day gets picked. An interval habit reminds from the day
 * it falls due until it is done, so a late one keeps asking.
 */
export function remindsOn(index: CheckInIndex, habit: Habit, date: string): boolean {
  if (habit.archivedAt || habit.deletedAt || date < habit.startDate) return false;
  if (doneOn(index, habit, date)) return false;
  const { schedule } = habit;
  switch (schedule.kind) {
    case 'daily':
    case 'weekdays':
      return scheduledOn(schedule, date);
    case 'interval':
      return date >= intervalDueAsOf(index, habit, date);
    case 'perPeriod': {
      const { start, end } = periodBounds(date, schedule.period);
      return doneInPeriod(index, habit, start, end) < schedule.times;
    }
  }
}

/** Check-ins a smart reminder needs before it trusts what it has learned. */
export const SMART_REMINDER_MIN_SAMPLES = 5;
/** How far back, and how many check-ins, a smart reminder learns from. */
const SMART_REMINDER_WINDOW_DAYS = 42;
const SMART_REMINDER_MAX_SAMPLES = 30;
/** How long before the usual time the reminder comes. */
export const SMART_REMINDER_LEAD_MINUTES = 30;
/** Weekdays and weekends get their own time only when they differ by this much. */
const SMART_REMINDER_SPLIT_MINUTES = 60;

export interface UsualTime {
  /** 'HH:mm' the habit is usually done by. */
  usual: string;
  /** 'HH:mm' a smart reminder fires: a little before `usual`, on a five-minute mark. */
  remindAt: string;
  /** How many check-ins it was learned from. */
  samples: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const hhmm = (minutes: number) => `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;

const DAY_MINUTES = 24 * 60;

/**
 * The median of times of day, read around the clock rather than along it.
 *
 * The day is cut at the widest stretch with no check-ins, not at midnight, so
 * a habit done at 23:55 one night and 00:05 the next reads as about midnight
 * rather than as noon, the plain average of the two.
 */
function clockMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  let cut = 0;
  let widest = sorted[0] + DAY_MINUTES - sorted[sorted.length - 1];
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap > widest) [widest, cut] = [gap, i];
  }
  const unwrapped = [...sorted.slice(cut), ...sorted.slice(0, cut).map((m) => m + DAY_MINUTES)];
  const mid = unwrapped.length >> 1;
  const median = unwrapped.length % 2 ? unwrapped[mid] : Math.round((unwrapped[mid - 1] + unwrapped[mid]) / 2);
  return median % DAY_MINUTES;
}

/** Minutes between two times of day, the short way round. */
function clockDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % DAY_MINUTES;
  return Math.min(d, DAY_MINUTES - d);
}

function usualTimeFrom(minutes: number[]): UsualTime {
  const usual = clockMedian(minutes);
  // Not back across midnight: a reminder for a habit done just after it comes
  // at the start of that day, not late the evening before.
  const remind = Math.max(0, Math.floor((usual - SMART_REMINDER_LEAD_MINUTES) / 5) * 5);
  return { usual: hhmm(usual), remindAt: hhmm(remind), samples: minutes.length };
}

/**
 * When the habit is usually done, as of `date`, from the wall-clock time its
 * check-ins were last written — read in the device's own zone.
 *
 * Only a check-in written on the day it is for counts: one filled in the next
 * morning, or backdated from the grid, says when the history was tidied, not
 * when the habit was done. The median is what is kept, so the odd late night
 * moves nothing. Weekends get their own time when they clearly run later or
 * earlier and there are enough of them to say so.
 *
 * Null until there are SMART_REMINDER_MIN_SAMPLES to go on.
 */
export function usualCheckInTime(
  checkIns: readonly HabitCheckIn[],
  habit: Habit,
  date: string
): UsualTime | null {
  const since = shiftDate(date, -SMART_REMINDER_WINDOW_DAYS);
  const samples: { date: string; minutes: number }[] = [];
  for (const c of checkIns) {
    if (c.habitId !== habit.id || c.deletedAt || c.count <= 0) continue;
    if (c.date < since || c.date >= date || c.date < habit.startDate) continue;
    const at = new Date(c.updatedAt);
    if (Number.isNaN(at.getTime()) || toISODate(at) !== c.date) continue;
    samples.push({ date: c.date, minutes: at.getHours() * 60 + at.getMinutes() });
  }
  samples.sort((a, b) => (a.date < b.date ? 1 : -1));
  const recent = samples.slice(0, SMART_REMINDER_MAX_SAMPLES);
  if (recent.length < SMART_REMINDER_MIN_SAMPLES) return null;

  const all = usualTimeFrom(recent.map((s) => s.minutes));
  const weekend = recent.filter((s) => isWeekend(s.date)).map((s) => s.minutes);
  const weekdays = recent.filter((s) => !isWeekend(s.date)).map((s) => s.minutes);
  if (weekend.length < SMART_REMINDER_MIN_SAMPLES || weekdays.length < SMART_REMINDER_MIN_SAMPLES) return all;
  if (clockDistance(clockMedian(weekend), clockMedian(weekdays)) < SMART_REMINDER_SPLIT_MINUTES) return all;
  return usualTimeFrom(isWeekend(date) ? weekend : weekdays);
}
