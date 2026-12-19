jest.mock('../src/data/storage', () => ({}));
import { habitCheckInId, indexCheckIns } from '@yarukoto/domain/habits';
import {
  headline, inkWeek, inkWeekDue, outlook, sealFor, summary, weekLabel,
} from '../src/components/inkWeek/inkWeek';
import type { Habit, Task } from '../src/data/types';

// A Sunday, the last day of the week of Dec 14.
const SUNDAY = '2026-12-20';

function task(fields: Partial<Task>): Task {
  return {
    id: Math.random().toString(36).slice(2),
    title: 'Task',
    notes: '',
    priority: 'none',
    listId: null,
    tags: [],
    subtasks: [],
    completed: false,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    order: 0,
    ...fields,
  } as Task;
}

/** Finished at noon local time on `date`. */
const done = (date: string, fields: Partial<Task> = {}) =>
  task({ completed: true, completedAt: new Date(date + 'T12:00:00').toISOString(), ...fields });

const none = indexCheckIns([]);

describe('the week on the scroll', () => {
  test('counts each finished task on the local day it was done, Monday through Sunday', () => {
    const tasks = [
      done('2026-12-14'), done('2026-12-17'), done('2026-12-17'), done('2026-12-17'), done('2026-12-20'),
      done('2026-12-13'), // the Sunday before
      done('2026-12-17', { deletedAt: '2026-12-18T00:00:00Z' }),
      task({ completed: true }), // no time recorded
    ];
    const week = inkWeek(tasks, [], none, SUNDAY);
    expect(week.start).toBe('2026-12-14');
    expect(week.days.map((d) => d.done)).toEqual([1, 0, 0, 3, 0, 0, 1]);
    expect(week.done).toBe(5);
    expect(week.active).toBe(3);
    expect(week.best).toBe(3);
    expect(sealFor(week)).toBe('木');
    expect(summary(week)).toBe('5 things done. Thursday carried it.');
  });

  test('a tie goes to the earlier day, and an empty week has no seal', () => {
    const tied = inkWeek([done('2026-12-15'), done('2026-12-19')], [], none, SUNDAY);
    expect(tied.best).toBe(1);
    const empty = inkWeek([], [], none, SUNDAY);
    expect(empty.best).toBe(-1);
    expect(sealFor(empty)).toBeNull();
    expect(headline(empty)).toBe('A quiet week.');
    expect(summary(empty)).toBe('Nothing checked off. Rest counts too.');
  });

  test('looks ahead without pushing: overdue and next week only count open tasks', () => {
    const tasks = [
      task({ dueDate: '2026-12-18' }),
      task({ dueDate: '2026-12-21' }),
      task({ dueDate: '2026-12-27' }),
      task({ dueDate: '2026-12-28' }), // the week after next
      task({ dueDate: '2026-12-10', completed: true, completedAt: '2026-12-10T10:00:00Z' }),
    ];
    const week = inkWeek(tasks, [], none, SUNDAY);
    expect(week.overdue).toBe(1);
    expect(week.ahead).toBe(2);
    expect(outlook(week)).toBe('2 tasks are waiting next week. One task is overdue.');
    expect(outlook(inkWeek([], [], none, SUNDAY))).toBe('Next week is open. Nothing is overdue.');
  });

  test('counts the cranes folded this week', () => {
    const habit = {
      id: 'h', name: 'Walk', color: '#0E8A8A', schedule: { kind: 'daily' }, perDay: 1,
      startDate: '2026-11-01', order: 0, updatedAt: '',
    } as Habit;
    const index = indexCheckIns(['2026-12-13', '2026-12-15', '2026-12-16'].map((date) => ({
      id: habitCheckInId('h', date), habitId: 'h', date, count: 1, updatedAt: '',
    })));
    expect(inkWeek([], [habit], index, SUNDAY).cranes).toBe(2);
  });

  test('opens by itself once, on Sunday evening, for a week with something in it', () => {
    const week = inkWeek([done('2026-12-16')], [], none, SUNDAY);
    const at = (iso: string) => new Date(iso);
    expect(inkWeekDue(at('2026-12-20T18:00:00'), week, null)).toBe(true);
    expect(inkWeekDue(at('2026-12-20T18:00:00'), week, week.start)).toBe(false);
    expect(inkWeekDue(at('2026-12-20T16:59:00'), week, null)).toBe(false);
    expect(inkWeekDue(at('2026-12-19T20:00:00'), week, null)).toBe(false);
    expect(inkWeekDue(at('2026-12-20T18:00:00'), inkWeek([], [], none, SUNDAY), null)).toBe(false);
  });

  test('names the week by its ISO number and dates', () => {
    expect(weekLabel('2026-12-14')).toBe('Week 51 · Dec 14 – 20');
    expect(weekLabel('2026-12-28')).toBe('Week 53 · Dec 28 – Jan 3');
  });
});
