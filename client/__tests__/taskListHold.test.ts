import { buildSampleData } from '../src/data/sampleData';
import { taskMenuActions, taskMenuPatch } from '../src/components/taskMenuActions';
import { previewTaskDrop, taskDropPosition, type TaskDrag } from '../src/components/taskDropPosition';

describe('task list drag', () => {
  const items = ['header', 'a', 'b', 'c', 'nextHeader', 'd'].map((key) => ({ key }));
  const hover = (source: string, anchor: string, after: boolean): TaskDrag => ({ phase: 'hover', source, anchor, after });

  it.each([
    ['a', 'c', true, 3],
    ['a', 'c', false, 2],
    ['c', 'a', true, 2],
    ['c', 'a', false, 1],
    ['a', 'nextHeader', true, 4],
    ['d', 'nextHeader', false, 4],
  ] as const)('previews %s beside %s (after = %s) at index %i', (source, anchor, after, to) => {
    const drag = hover(source, anchor, after);
    const preview = previewTaskDrop(items, drag);
    expect(preview[to].key).toBe(source);
    expect(taskDropPosition(items, { ...drag, phase: 'drop' })?.to).toBe(to);
    expect(previewTaskDrop(items, null)).toBe(items);
    expect(items.map((item) => item.key)).toEqual(['header', 'a', 'b', 'c', 'nextHeader', 'd']);
  });

  it('keeps a stationary hold in place and ignores stale drops after a sync', () => {
    expect(previewTaskDrop(items, hover('b', 'c', false))).toBe(items);
    expect(taskDropPosition(items, hover('missing', 'c', true))).toBeNull();
    expect(taskDropPosition(items, hover('a', 'missing', false))).toBeNull();
    expect(taskDropPosition([{ key: 'new' }, ...items], hover('b', 'a', false))).toEqual({ from: 3, to: 2 });
  });
});

describe('task menu', () => {
  const now = new Date(2026, 11, 31, 12);
  const repeating = buildSampleData(now).tasks.find((task) => !!task.repeat && !task.completed)!;

  it('offers skip only for open repeats, with a destructive delete action', () => {
    expect(taskMenuActions(repeating, now).some((item) => item.id === 'skip')).toBe(true);
    for (const task of [{ ...repeating, repeat: undefined }, { ...repeating, completed: true }]) {
      const actions = taskMenuActions(task, now);
      expect(actions.some((item) => item.id === 'skip')).toBe(false);
      expect(actions.find((item) => item.id === 'delete')?.destructive).toBe(true);
    }
  });

  it('checks the current choices and applies only the chosen quick edit', () => {
    const menu = taskMenuActions({ ...repeating, dueDate: '2027-01-01', priority: 'medium' }, now);
    const checked = menu.flatMap((item) => item.children ?? []).filter((item) => item.checked);
    expect(checked.map((item) => item.id)).toEqual(['tomorrow', 'medium']);
    expect(taskMenuPatch('tomorrow', now)).toEqual({ dueDate: '2027-01-01' });
    expect(taskMenuPatch('noDate', now)).toStrictEqual({ dueDate: undefined });
    expect(taskMenuPatch('medium', now)).toEqual({ priority: 'medium' });
    expect(taskMenuPatch('pickDate', now)).toBeUndefined();
  });
});
