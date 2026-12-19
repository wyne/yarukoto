jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(),
  useAudioPlayer: () => ({ pause: jest.fn(), play: jest.fn(), seekTo: jest.fn(async () => undefined) }),
}));

jest.mock('../modules/notification-actions/src/NotificationActionsModule', () => ({
  setNativeCredentials: jest.fn(),
}));

jest.mock('../src/data/storage', () => ({}));
import { adjacentMonth, craneMonth, craneWeek, foldProgress, historyOn, paperFor } from '../src/components/habits/cranes';
import { craneFrame } from '../src/components/habits/craneFold';
import { Api, SyncBatch, SyncPush } from '../src/data/api';
import { Outbox, pushDirty } from '../src/data/sync';
import { Habit, HabitCheckIn, ServerFeature } from '../src/data/types';
import { buildSampleData } from '../src/data/sampleData';
import { reduceTaskState } from '../src/data/TaskContext';
import {
  askedOn,
  craneCount,
  daySummary,
  habitCheckInId,
  habitDayState,
  habitStreak,
  indexCheckIns,
  normalizeReminderTimes,
  periodProgress,
  remindsOn,
  scheduleLabel,
  shiftDate,
} from '@yarukoto/domain/habits';

// A Thursday.
const TODAY = '2026-12-17';

function habit(schedule: Habit['schedule'], fields: Partial<Habit> = {}): Habit {
  return {
    id: 'h-1',
    name: 'Habit',
    color: '#0E8A8A',
    schedule,
    perDay: 1,
    startDate: '2026-11-01',
    order: 0,
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...fields,
  };
}

function index(dates: string[], count = 1, habitId = 'h-1') {
  return indexCheckIns(
    dates.map((date): HabitCheckIn => ({ id: habitCheckInId(habitId, date), habitId, date, count, updatedAt: '' }))
  );
}

const back = (n: number) => shiftDate(TODAY, -n);

describe('paper cranes', () => {
  test('one crane per perfect day, including corrected days and excluding future or partial days', () => {
    const daily = habit({ kind: 'daily' });
    const water = habit({ kind: 'daily' }, { id: 'water', perDay: 2 });
    const flexible = habit({ kind: 'perPeriod', period: 'week', times: 1 }, { id: 'gym' });
    const habits = [daily, water, flexible];
    const dates = [back(17), back(16), back(1), TODAY, shiftDate(TODAY, 1)];
    const idx = index(dates);
    idx.set('water', new Map(dates.map((d) => [d, d === TODAY ? 1 : 2])));
    const december = () => craneMonth(idx, habits, '2026-12', TODAY);
    expect(december()).toEqual(['2026-12-01', back(1)]);
    idx.get('water')!.set(TODAY, 2);
    expect(december()).toEqual(['2026-12-01', back(1), TODAY]);
    idx.set('gym', new Map([[TODAY, 1]]));
    expect(december()).toHaveLength(3);
    idx.get('water')!.set(back(1), 0);
    expect(december()).toEqual(['2026-12-01', TODAY]);
    expect(craneWeek(idx, habits, TODAY, TODAY).filter((d) => d.perfect)).toEqual([{ date: TODAY, perfect: true }]);
    expect(craneMonth(idx, [], '2026-12', TODAY)).toEqual([]);
  });

  test('archiving retains earlier cranes and no longer asks for the habit today', () => {
    const archived = habit({ kind: 'daily' }, { archivedAt: TODAY + 'T12:00:00Z' });
    const idx = index([back(1)]);
    expect(historyOn(idx, [archived], back(1)).perfect).toBe(true);
    expect(historyOn(idx, [archived], TODAY).asked).toHaveLength(0);
    expect(craneMonth(idx, [archived], '2026-12', TODAY)).toEqual([back(1)]);
  });

  test('month changes cross years and include the last day of a leap month', () => {
    expect(adjacentMonth('2026-12', 1)).toBe('2027-01');
    expect(adjacentMonth('2027-01', -1)).toBe('2026-12');
    const leap = '2028-02-29';
    expect(craneMonth(index([leap]), [habit({ kind: 'daily' })], '2028-02', leap)).toEqual([leap]);
  });

  test('each completion advances the paper, and only a complete day finishes the crane', () => {
    expect(foldProgress(0, 0)).toBe(0);
    for (const total of [1, 2, 3, 4, 7, 20]) {
      let previous = 0;
      for (let done = 1; done <= total; done++) {
        const next = foldProgress(done, total);
        expect(next).toBeGreaterThan(previous);
        expect(next === 1).toBe(done === total);
        previous = next;
      }
    }
    expect(new Set(Array.from({ length: 7 }, (_, day) => paperFor(back(day)))).size).toBeGreaterThan(1);
  });

  test('the folding faces stay finite through the turn and finish on the icon silhouette', () => {
    for (let i = 0; i <= 100; i++) {
      for (const d of Object.values(craneFrame(i / 100))) expect(d).toMatch(/^M[-.0-9 L]+Z$/);
    }
    expect(craneFrame(1).wing).toBe('M-65.00 320.00L-104.00 77.00L372.00 -329.00Z');
  });
});

describe('fixed-day habits', () => {
  test('today undone is due, not a break; a past undone day breaks the run', () => {
    const h = habit({ kind: 'daily' });
    const idx = index([back(1), back(2), back(3), back(5)]);
    expect(habitDayState(idx, h, TODAY, TODAY)).toBe('due');
    expect(habitDayState(idx, h, back(4), TODAY)).toBe('missed');
    expect(habitStreak(idx, h, TODAY)).toMatchObject({ current: 3, unit: 'day' });
  });

  test('days off never break a weekday streak', () => {
    // Mon, Wed, Fri.
    const h = habit({ kind: 'weekdays', days: [1, 3, 5] });
    const idx = index(['2026-12-16', '2026-12-14', '2026-12-11', '2026-12-09']);
    expect(habitDayState(idx, h, TODAY, TODAY)).toBe('off');
    expect(habitDayState(idx, h, '2026-12-15', TODAY)).toBe('off');
    expect(habitStreak(idx, h, TODAY).current).toBe(4);
    expect(askedOn(idx, h, TODAY)).toBe(false);
  });

  test('a count habit is partial until it reaches its goal', () => {
    const h = habit({ kind: 'daily' }, { perDay: 8 });
    expect(habitDayState(index([TODAY], 5), h, TODAY, TODAY)).toBe('partial');
    expect(habitDayState(index([TODAY], 8), h, TODAY, TODAY)).toBe('done');
  });

  test('best outlives a broken run', () => {
    const h = habit({ kind: 'daily' }, { startDate: back(10) });
    const idx = index([back(10), back(9), back(8), back(7), back(5)]);
    expect(habitStreak(idx, h, TODAY)).toMatchObject({ current: 0, best: 4 });
  });
});

describe('interval habits', () => {
  const h = habit({ kind: 'interval', every: 3, unit: 'day' });

  test('a check-in covers the days until it is due again', () => {
    const idx = index([back(3)]);
    expect(habitDayState(idx, h, back(2), TODAY)).toBe('covered');
    expect(habitDayState(idx, h, back(1), TODAY)).toBe('covered');
    expect(habitDayState(idx, h, TODAY, TODAY)).toBe('due');
    expect(askedOn(idx, h, TODAY)).toBe(true);
    expect(askedOn(idx, h, back(1))).toBe(false);
  });

  test('past due is late today and missed before', () => {
    const idx = index([back(5)]);
    expect(habitDayState(idx, h, back(2), TODAY)).toBe('missed');
    expect(habitDayState(idx, h, TODAY, TODAY)).toBe('late');
    expect(habitStreak(idx, h, TODAY).current).toBe(0);
  });

  test('on-time check-ins count in a row', () => {
    const idx = index([back(9), back(6), back(3)]);
    expect(habitStreak(idx, h, TODAY)).toMatchObject({ current: 3, unit: 'time' });
  });

  test('every few weeks counts in weeks', () => {
    const fortnightly = habit({ kind: 'interval', every: 2, unit: 'week' });
    const idx = index([back(10)]);
    expect(habitDayState(idx, fortnightly, TODAY, TODAY)).toBe('covered');
  });
});

describe('period habits', () => {
  const h = habit({ kind: 'perPeriod', times: 3, period: 'week' });

  test('open until the target is met, then the rest of the week is free', () => {
    // Mon 14 and Tue 15.
    const two = index(['2026-12-14', '2026-12-15']);
    expect(habitDayState(two, h, TODAY, TODAY)).toBe('open');
    expect(periodProgress(two, h, TODAY)).toEqual({ done: 2, target: 3, period: 'week', daysLeft: 4 });
    // Any of the four days left will do, so today isn't asked of it yet.
    expect(askedOn(two, h, TODAY)).toBe(false);

    const three = index(['2026-12-14', '2026-12-15', '2026-12-16']);
    expect(habitDayState(three, h, TODAY, TODAY)).toBe('covered');
    expect(askedOn(three, h, TODAY)).toBe(false);
  });

  test('asked only once the days left are no more than the times still needed', () => {
    const one = index(['2026-12-14']);
    // Thu 17: two more needed, four days left.
    expect(askedOn(one, h, TODAY)).toBe(false);
    // Sat 19: two more needed, two days left.
    expect(askedOn(one, h, '2026-12-19')).toBe(true);
    // A day it was done counts either way.
    expect(askedOn(index(['2026-12-14', TODAY]), h, TODAY)).toBe(true);
  });

  test('a week of daily habits kept, and a weekly goal met late, is all perfect days', () => {
    const daily = habit({ kind: 'daily' }, { id: 'h-d' });
    const weekly = habit({ kind: 'perPeriod', times: 1, period: 'week' }, { id: 'h-w' });
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'];
    const idx = indexCheckIns([
      ...days.map((date) => ({ id: habitCheckInId('h-d', date), habitId: 'h-d', date, count: 1, updatedAt: '' })),
      { id: habitCheckInId('h-w', TODAY), habitId: 'h-w', date: TODAY, count: 1, updatedAt: '' },
    ]);
    for (const date of days) expect(daySummary(idx, [daily, weekly], date).perfect).toBe(true);
  });

  test('the streak counts weeks that met the target, and this week does not break it', () => {
    const idx = index(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-14']);
    expect(habitStreak(idx, h, TODAY)).toMatchObject({ current: 2, unit: 'week' });
  });
});

test('the day summary counts a perfect day', () => {
  const daily = habit({ kind: 'daily' });
  const other = habit({ kind: 'daily' }, { id: 'h-2' });
  const idx = indexCheckIns([
    { id: habitCheckInId('h-1', TODAY), habitId: 'h-1', date: TODAY, count: 1, updatedAt: '' },
    { id: habitCheckInId('h-2', TODAY), habitId: 'h-2', date: TODAY, count: 1, updatedAt: '' },
  ]);
  expect(daySummary(idx, [daily, other], TODAY)).toMatchObject({ done: 2, perfect: true });
  expect(craneCount(idx, [daily, other])).toBe(2);
});

test('schedule labels read the way the editor says them', () => {
  expect(scheduleLabel(habit({ kind: 'weekdays', days: [5, 1, 3] }))).toBe('Mon · Wed · Fri');
  expect(scheduleLabel(habit({ kind: 'interval', every: 3, unit: 'day' }))).toBe('Every 3 days');
  expect(scheduleLabel(habit({ kind: 'perPeriod', times: 4, period: 'month' }))).toBe('4 times a month');
  expect(scheduleLabel(habit({ kind: 'daily' }, { perDay: 8 }))).toBe('Every day · 8 a day');
});

describe('state and sync', () => {
  const base = { ...buildSampleData(new Date('2026-12-17T12:00:00')), viewPrefs: [], savedFilters: [], mode: 'sample' as const, serverUrl: '', token: '' };

  test('checking in twice on one day keeps one record, and undoing writes a zero', () => {
    const empty = { ...base, habitCheckIns: [] };
    const once = reduceTaskState(empty, { type: 'SET_CHECK_IN', habitId: 'h-stretch', date: TODAY, count: 1 });
    const again = reduceTaskState(once, { type: 'SET_CHECK_IN', habitId: 'h-stretch', date: TODAY, count: 2 });
    expect(again.habitCheckIns).toHaveLength(1);
    expect(again.habitCheckIns[0]).toMatchObject({ id: habitCheckInId('h-stretch', TODAY), count: 2 });
    const undone = reduceTaskState(again, { type: 'SET_CHECK_IN', habitId: 'h-stretch', date: TODAY, count: 0 });
    expect(undone.habitCheckIns[0].count).toBe(0);
    expect(undone.habitCheckIns[0].updatedAt).not.toBe('');
  });

  test('a habit that arrives deleted drops its cached days', () => {
    const h = base.habits[0];
    expect(base.habitCheckIns.some((c) => c.habitId === h.id)).toBe(true);
    const merged = reduceTaskState(base, {
      type: 'MERGE',
      dirtyIds: new Set(),
      tasks: [], lists: [], folders: [], viewPrefs: [], savedFilters: [],
      habits: [{ ...h, name: '', deletedAt: '2099-01-01T00:00:00.000Z', updatedAt: '2099-01-01T00:00:00.000Z' }],
    });
    expect(merged.habitCheckIns.some((c) => c.habitId === h.id)).toBe(false);
    expect(merged.habitCheckIns.length).toBeGreaterThan(0);
  });

  async function pushWith(features: readonly ServerFeature[], patch: Partial<Habit> = {}) {
    const sent: SyncPush[] = [];
    const empty: SyncBatch = { now: '', tasks: [], lists: [], folders: [], viewPrefs: [], savedFilters: [], removed: { tasks: [], lists: [] } };
    const api = { push: async (batch: SyncPush) => (sent.push(batch), empty) } as Partial<Api> as Api;
    const h = { ...base.habits[0], ...patch };
    const c = base.habitCheckIns[0];
    const outbox = new Outbox([h.id, c.id]);
    await pushDirty(api, outbox, { ...base, habits: [h], habitCheckIns: [c] }, new Set(), features);
    return { sent, outbox };
  }

  test('habits are pushed to a server that keeps them', async () => {
    const { sent, outbox } = await pushWith(['habits']);
    expect(sent[0].habits).toHaveLength(1);
    expect(sent[0].habitCheckIns).toHaveLength(1);
    expect(outbox.size).toBe(0);
  });

  test('reminder times go up only to a server that keeps them', async () => {
    const patch = { reminderTimes: ['08:00'] };
    expect((await pushWith(['habits', 'habitReminders'], patch)).sent[0].habits?.[0].reminderTimes).toEqual(['08:00']);
    const stripped = (await pushWith(['habits'], patch)).sent[0].habits?.[0];
    expect(stripped).toBeDefined();
    expect(stripped && 'reminderTimes' in stripped).toBe(false);
  });

  test('habits are left off for a server that has said it cannot keep them', async () => {
    const { sent } = await pushWith([]);
    expect(sent[0].habits).toBeUndefined();
    expect(sent[0].habitCheckIns).toBeUndefined();
  });
});

describe('habit reminders', () => {
  test('reminder times are kept valid, unique, sorted and few', () => {
    expect(normalizeReminderTimes(['21:00', '07:30', '07:30', '24:00', '7:00', 3, null])).toEqual(['07:30', '21:00']);
    expect(normalizeReminderTimes(['01:00', '02:00', '03:00', '04:00', '05:00'])).toHaveLength(4);
    expect(normalizeReminderTimes(undefined)).toEqual([]);
  });

  test('a day already done never reminds', () => {
    const h = habit({ kind: 'daily' });
    expect(remindsOn(index([]), h, TODAY)).toBe(true);
    expect(remindsOn(index([TODAY]), h, TODAY)).toBe(false);
    // Part of the way to the goal still reminds.
    expect(remindsOn(index([TODAY], 1), habit({ kind: 'daily' }, { perDay: 3 }), TODAY)).toBe(true);
  });

  test('fixed days remind only on their days', () => {
    const h = habit({ kind: 'weekdays', days: [1, 3, 5] });
    expect(remindsOn(index([]), h, TODAY)).toBe(false); // Thursday
    expect(remindsOn(index([]), h, shiftDate(TODAY, 1))).toBe(true); // Friday
  });

  test('an interval habit reminds from its due day until done', () => {
    const h = habit({ kind: 'interval', every: 3, unit: 'day' });
    const idx = index([back(1)]);
    expect(remindsOn(idx, h, TODAY)).toBe(false);
    expect(remindsOn(idx, h, shiftDate(TODAY, 1))).toBe(false);
    expect(remindsOn(idx, h, shiftDate(TODAY, 2))).toBe(true);
    expect(remindsOn(idx, h, shiftDate(TODAY, 5))).toBe(true);
  });

  test('a period habit reminds every day until its target is met', () => {
    const h = habit({ kind: 'perPeriod', times: 2, period: 'week' });
    // Mon 14th and Tue 15th done: the week is met, so the rest of it is quiet.
    expect(remindsOn(index(['2026-12-14', '2026-12-15']), h, TODAY)).toBe(false);
    expect(remindsOn(index(['2026-12-14']), h, TODAY)).toBe(true);
    // Next week starts over.
    expect(remindsOn(index(['2026-12-14', '2026-12-15']), h, '2026-12-21')).toBe(true);
  });

  test('archived and not-yet-started habits stay quiet', () => {
    expect(remindsOn(index([]), habit({ kind: 'daily' }, { archivedAt: '2026-12-01T00:00:00.000Z' }), TODAY)).toBe(false);
    expect(remindsOn(index([]), habit({ kind: 'daily' }, { startDate: shiftDate(TODAY, 1) }), TODAY)).toBe(false);
  });
});
