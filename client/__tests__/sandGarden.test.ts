import { gardenMonths, TASKS_PER_RING } from '../src/components/archive/garden';
import { Task } from '../src/data/types';

const T0 = '2026-06-01T12:00:00.000Z';
const base: Task = {
  id: 't',
  title: 'sweep',
  notes: '',
  priority: 'none',
  listId: null,
  tags: [],
  subtasks: [],
  completed: false,
  createdAt: T0,
  updatedAt: T0,
  order: 0,
};

function done(at: Date, n = 1, extra: Partial<Task> = {}): Task[] {
  return Array.from({ length: n }, (_, i) => ({
    ...base,
    id: `${at.toISOString()}-${i}`,
    completed: true,
    completedAt: at.toISOString(),
    ...extra,
  }));
}

const now = new Date(2026, 11, 19, 15, 0);

test('a stone for each month from the first finished task, oldest first', () => {
  const months = gardenMonths([...done(new Date(2026, 8, 3), 30), ...done(new Date(2026, 11, 1), 5)], now);
  expect(months.map((m) => m.key)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
  expect(months.map((m) => m.count)).toEqual([30, 0, 0, 5]);
  expect(months.map((m) => m.rings)).toEqual([1, 0, 0, 0]);
  expect(months.at(-1)!.current).toBe(true);
});

test('holds six months at most, and leaves out open and trashed tasks', () => {
  const tasks = [
    ...done(new Date(2026, 2, 10), 4),
    ...done(new Date(2026, 6, 10), 2),
    ...done(new Date(2026, 6, 11), 1, { deletedAt: '2026-07-12T00:00:00.000Z' }),
    { ...base, id: 'open' },
  ];
  const months = gardenMonths(tasks, now);
  expect(months).toHaveLength(6);
  expect(months[0].key).toBe('2026-07');
  expect(months[0].count).toBe(2);
});

test("today's finished tasks mark the rings they completed as new", () => {
  const earlier = done(new Date(2026, 11, 5), TASKS_PER_RING * 2 - 3);
  const today = done(new Date(2026, 11, 19, 9), 4);
  const [month] = gardenMonths([...earlier, ...today], now);
  expect(month.rings).toBe(2);
  expect(month.newRings).toBe(1);
  expect(gardenMonths(earlier, now)[0].newRings).toBe(0);
});

test('nothing finished, no garden', () => {
  expect(gardenMonths([{ ...base }], now)).toEqual([]);
});
