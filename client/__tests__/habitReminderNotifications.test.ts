jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  AndroidImportance: { DEFAULT: 3 },
}));

import { habitCheckInId } from '@yarukoto/domain/habits';
import { task } from '../test/fixtures';
import {
  HABIT_REMINDER_DAYS,
  buildHabitReminderNotificationRequests,
  parseHabitReminderNotificationData,
} from '../src/data/habitReminderNotifications';
import {
  HABIT_REMINDER_CHANNEL_ID,
  MAX_SCHEDULED_TASK_REMINDERS,
  buildTaskReminderNotificationRequests,
  capReminderRequests,
} from '../src/data/taskReminderNotifications';
import type { Habit, HabitCheckIn } from '../src/data/types';

// Thursday 17 December 2026, 10:00 local.
const NOW = new Date(2026, 11, 17, 10, 0);

function habit(fields: Partial<Habit> = {}): Habit {
  return {
    id: 'h-1',
    name: 'Stretch',
    color: '#0E8A8A',
    schedule: { kind: 'daily' },
    perDay: 1,
    startDate: '2026-12-01',
    order: 0,
    updatedAt: '2026-12-01T00:00:00.000Z',
    reminderTimes: ['09:00', '20:00'],
    ...fields,
  };
}

const checkIn = (date: string, count = 1, habitId = 'h-1'): HabitCheckIn => ({
  id: habitCheckInId(habitId, date),
  habitId,
  date,
  count,
  updatedAt: '',
});

const days = (requests: { date: string }[]) => [...new Set(requests.map((r) => r.date))];

describe('habit reminder notifications', () => {
  test('queues each time on each day ahead, skipping times already past', () => {
    const requests = buildHabitReminderNotificationRequests([habit()], [], NOW);
    // Today's 9:00 is gone; 20:00 stays. Then two a day for the rest of the week.
    expect(requests).toHaveLength(1 + 2 * (HABIT_REMINDER_DAYS - 1));
    expect(requests[0].date).toBe('2026-12-17');
    expect(requests[0].fireAt).toEqual(new Date(2026, 11, 17, 20, 0));
    expect(requests[0].request.content.title).toBe('Stretch');
    expect(requests[0].request.trigger).toMatchObject({ channelId: HABIT_REMINDER_CHANNEL_ID });
    expect(parseHabitReminderNotificationData(requests[0].request.content.data)).toEqual({
      kind: 'habitReminder',
      habitId: 'h-1',
      date: '2026-12-17',
    });
  });

  test('a day done is left out, and a partial day says how far it got', () => {
    const done = buildHabitReminderNotificationRequests([habit()], [checkIn('2026-12-17')], NOW);
    expect(days(done)).not.toContain('2026-12-17');

    const partial = buildHabitReminderNotificationRequests([habit({ perDay: 8 })], [checkIn('2026-12-17', 3)], NOW);
    expect(partial[0].request.content.body).toBe('3 of 8 so far today');
  });

  test('follows the schedule: fixed days only on their days', () => {
    const requests = buildHabitReminderNotificationRequests(
      [habit({ schedule: { kind: 'weekdays', days: [1, 5] }, reminderTimes: ['08:00'] })],
      [],
      NOW
    );
    expect(days(requests)).toEqual(['2026-12-18', '2026-12-21']);
  });

  test('habits without times, archived or deleted queue nothing', () => {
    expect(buildHabitReminderNotificationRequests([habit({ reminderTimes: [] })], [], NOW)).toEqual([]);
    expect(buildHabitReminderNotificationRequests([habit({ reminderTimes: undefined })], [], NOW)).toEqual([]);
    expect(buildHabitReminderNotificationRequests([habit({ archivedAt: 'x' })], [], NOW)).toEqual([]);
    expect(buildHabitReminderNotificationRequests([habit({ deletedAt: 'x' })], [], NOW)).toEqual([]);
  });

  test('a period habit stops once its target for the week is met', () => {
    const h = habit({ schedule: { kind: 'perPeriod', times: 2, period: 'week' }, reminderTimes: ['19:00'] });
    const met = buildHabitReminderNotificationRequests([h], [checkIn('2026-12-14'), checkIn('2026-12-16')], NOW);
    // Nothing for the rest of this week; next week (from Monday the 21st) asks again.
    expect(days(met)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    const open = buildHabitReminderNotificationRequests([h], [checkIn('2026-12-14')], NOW);
    expect(open[0].request.content.body).toBe('1 more this week');
  });

  test('task and habit reminders share one cap, soonest first', () => {
    const habits = Array.from({ length: 6 }, (_, i) =>
      habit({ id: `h-${i}`, reminderTimes: ['06:00', '12:00', '18:00', '23:00'] })
    );
    const late = task('t-1', { dueDate: '2026-12-30', reminders: [{ id: 'r', offsetDays: 0, time: '09:00' }] });
    const soon = task('t-2', { dueDate: '2026-12-17', reminders: [{ id: 'r', offsetDays: 0, time: '11:00' }] });
    const merged = capReminderRequests([
      ...buildTaskReminderNotificationRequests([late, soon], [], NOW),
      ...buildHabitReminderNotificationRequests(habits, [], NOW),
    ]);
    expect(merged).toHaveLength(MAX_SCHEDULED_TASK_REMINDERS);
    const ids = merged.map((r) => r.identifier);
    expect(ids.some((id) => id.includes('t-2'))).toBe(true);
    expect(ids.some((id) => id.includes('t-1'))).toBe(false);
  });
});
