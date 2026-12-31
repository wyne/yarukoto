import { axisTop, dayTotal, describeCounts, graphSeries, sumDays } from '../src/data/activityGraph';
import { changesFor } from '../src/data/activityItems';
import { taskEdited } from '@yarukoto/domain/activity';
import { Task } from '../src/data/types';

const day = { date: '2026-12-01', create: 2, edit: 0, complete: 4, delete: 1 };

test('the graph stacks every kind until a filter narrows it', () => {
  expect(dayTotal(day, graphSeries(new Set()))).toBe(7);
  expect(graphSeries(new Set(['delete', 'complete'] as const))).toEqual(['complete', 'delete']);
  expect(dayTotal(day, graphSeries(new Set(['create'] as const)))).toBe(2);
});

test('the axis ends on a round number with a whole half', () => {
  expect([0, 1, 3, 5, 7, 11, 47, 61, 101].map(axisTop)).toEqual([2, 2, 4, 6, 10, 20, 60, 100, 200]);
});

test('counts read in pill order and leave out what did not happen', () => {
  expect(describeCounts(day, graphSeries(new Set()))).toBe('2 created, 4 completed, 1 deleted');
  expect(sumDays([day, day])).toMatchObject({ create: 4, edit: 0, complete: 8, delete: 2 });
});

const T0 = '2026-10-01T12:00:00.000Z';
const base: Task = {
  id: 't1',
  title: 'water plants',
  notes: '',
  priority: 'none',
  listId: null,
  tags: [],
  subtasks: [
    { id: 'a', title: 'fern', done: false },
    { id: 'b', title: 'ivy', done: false },
  ],
  completed: false,
  createdAt: T0,
  updatedAt: T0,
  order: 0,
};
const [a, b] = base.subtasks;

// The server counts an edit with taskEdited; the list names one with changesFor.
test.each<[string, Partial<Task>]>([
  ['nothing', {}],
  ['a reminder', { reminders: [{ id: 'r', offsetDays: 0, time: '09:00' }] }],
  ['completion', { completed: true, completedAt: T0 }],
  ['title', { title: 'water the plants' }],
  ['notes', { notes: 'hi' }],
  ['priority', { priority: 'high' }],
  ['date', { dueDate: '2026-10-02' }],
  ['time', { dueDate: '2026-10-02', dueTime: '09:00' }],
  ['list', { listId: 'home' }],
  ['tags', { tags: ['garden'] }],
  ['position', { order: 3 }],
  ['a subtask checked', { subtasks: [{ ...a, done: true }, b] }],
  ['a subtask renamed', { subtasks: [{ ...a, title: 'ferns' }, b] }],
  ['only spacing in a subtask', { subtasks: [{ ...a, title: ' fern ' }, b] }],
  ['subtasks reordered', { subtasks: [b, a] }],
  ['a subtask removed', { subtasks: [b] }],
  ['a subtask added', { subtasks: [a, b, { id: 'c', title: 'moss', done: false }] }],
])('the server and the list agree on whether %s is an edit', (_, change) => {
  const task = { ...base, ...change };
  expect(taskEdited(task, base)).toBe(changesFor(task, base, []).length > 0);
});
