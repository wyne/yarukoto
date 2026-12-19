import * as Notifications from 'expo-notifications';
import {
  CheckInIndex,
  countOn,
  indexCheckIns,
  normalizeReminderTimes,
  periodProgress,
  remindsOn,
  scheduleLabel,
  shiftDate,
  usualCheckInTime,
} from '@yarukoto/domain/habits';
import { fromISODate, toISODate } from './dateUtils';
import {
  FINGERPRINT_KEY,
  HABIT_REMINDER_CHANNEL_ID,
  HABIT_REMINDER_NOTIFICATION_PREFIX,
  ReminderNotificationRequest,
  fingerprintFor,
} from './taskReminderNotifications';
import type { Habit, HabitCheckIn } from './types';

/**
 * How many days ahead habit reminders are queued, today included.
 *
 * Each day is its own one-off notification rather than a repeating one, so a
 * day already done can be left out. That means the queue only reaches as far as
 * this from the last time the app ran — a week covers anyone keeping a habit
 * in the app, while leaving room under the shared cap for task reminders.
 */
export const HABIT_REMINDER_DAYS = 7;

export interface HabitReminderNotificationData {
  kind: 'habitReminder';
  habitId: string;
  date: string;
}

export interface HabitReminderNotificationRequest extends ReminderNotificationRequest {
  habitId: string;
  date: string;
}

export function habitReminderNotificationIdentifier(habitId: string, date: string, time: string): string {
  return `${HABIT_REMINDER_NOTIFICATION_PREFIX}${habitId}:${date}:${time}`;
}

export function parseHabitReminderNotificationData(
  data: Record<string, unknown> | undefined
): HabitReminderNotificationData | null {
  if (data?.kind !== 'habitReminder' || typeof data.habitId !== 'string' || typeof data.date !== 'string') return null;
  return { kind: 'habitReminder', habitId: data.habitId, date: data.date };
}

/**
 * What the reminder says under the habit's name: how far today has got when it
 * has started, what is left of a week or month target, or else the schedule.
 * Written for the day it fires, from what is known now; a check-in before then
 * changes it, and the reconciler replaces the queued one.
 */
function bodyFor(index: CheckInIndex, habit: Habit, date: string): string {
  const count = countOn(index, habit.id, date);
  if (count > 0) return `${count} of ${habit.perDay} so far today`;
  const progress = periodProgress(index, habit, date);
  if (progress) {
    const left = Math.max(0, progress.target - progress.done);
    return `${left} more this ${progress.period}`;
  }
  return scheduleLabel(habit);
}

function fireDate(date: string, time: string): Date | null {
  const [hour, minute] = time.split(':').map(Number);
  const fireAt = fromISODate(date);
  fireAt.setHours(hour, minute, 0, 0);
  return Number.isNaN(fireAt.getTime()) ? null : fireAt;
}

/**
 * Every habit reminder that should be queued now: each of a habit's times on
 * each day ahead that still wants one, by `remindsOn`.
 */
export function buildHabitReminderNotificationRequests(
  habits: readonly Habit[],
  checkIns: readonly HabitCheckIn[],
  now = new Date()
): HabitReminderNotificationRequest[] {
  const nowMs = now.getTime();
  const today = toISODate(now);
  const index = indexCheckIns(checkIns);
  const requests: HabitReminderNotificationRequest[] = [];
  const checkInsOf = new Map<string, HabitCheckIn[]>();
  for (const c of checkIns) {
    const list = checkInsOf.get(c.habitId);
    if (list) list.push(c);
    else checkInsOf.set(c.habitId, [c]);
  }

  for (const habit of habits) {
    const fixed = normalizeReminderTimes(habit.reminderTimes);
    if ((fixed.length === 0 && !habit.smartReminder) || habit.archivedAt || habit.deletedAt) continue;
    const title = habit.name.trim() || 'Habit';
    for (let offset = 0; offset < HABIT_REMINDER_DAYS; offset++) {
      const date = shiftDate(today, offset);
      if (!remindsOn(index, habit, date)) continue;
      const body = bodyFor(index, habit, date);
      // Learned per day, so a habit kept later at weekends is reminded later then.
      // Until there is enough history it adds nothing, and fixed times carry on.
      const smart = habit.smartReminder ? usualCheckInTime(checkInsOf.get(habit.id) ?? [], habit, date)?.remindAt : undefined;
      const times = smart && !fixed.includes(smart) ? [...fixed, smart] : fixed;
      for (const time of times) {
        const fireAt = fireDate(date, time);
        if (!fireAt || fireAt.getTime() <= nowMs) continue;
        const identifier = habitReminderNotificationIdentifier(habit.id, date, time);
        const fingerprint = fingerprintFor(title, body, fireAt);
        const data: HabitReminderNotificationData = { kind: 'habitReminder', habitId: habit.id, date };
        requests.push({
          identifier,
          habitId: habit.id,
          date,
          fireAt,
          fingerprint,
          request: {
            identifier,
            // No category, so no buttons: Mark done and Snooze are answered
            // natively for tasks, and a habit's check-in isn't one of them.
            // A tap opens the Habits tab, where checking in is one tap more.
            content: { title, body, sound: 'default', data: { ...data, [FINGERPRINT_KEY]: fingerprint } },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: fireAt,
              channelId: HABIT_REMINDER_CHANNEL_ID,
            },
          },
        });
      }
    }
  }
  return requests;
}
