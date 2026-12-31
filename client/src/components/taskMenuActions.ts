import { addDays, toISODate } from '../data/dateUtils';
import type { Priority, Task } from '../data/types';

export const DATES = [
  { id: 'today', label: 'Today', get: (now: Date) => toISODate(now) },
  { id: 'tomorrow', label: 'Tomorrow', get: (now: Date) => toISODate(addDays(now, 1)) },
  { id: 'nextWeek', label: 'Next week', get: (now: Date) => toISODate(addDays(now, 7)) },
  { id: 'noDate', label: 'No date', get: () => undefined },
] as const;

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Med' },
  { value: 'low', label: 'Low' },
  { value: 'none', label: 'None' },
];

export type TaskMenuCommand =
  | (typeof DATES)[number]['id']
  | Priority
  | 'complete' | 'skip' | 'pickDate' | 'move' | 'tags' | 'delete';

export interface TaskAction {
  id: TaskMenuCommand | 'date' | 'priority';
  title: string;
  image?: string;
  checked?: boolean;
  destructive?: boolean;
  children?: TaskAction[];
}

/** The same quick edits as TaskContextMenu, grouped into system submenus. */
export function taskMenuActions(task: Task, now: Date): TaskAction[] {
  return [
    {
      id: 'complete',
      title: task.completed ? 'Mark as not done' : 'Mark as done',
      image: task.completed ? 'circle' : 'checkmark.circle',
    },
    ...(task.repeat && !task.completed
      ? [{ id: 'skip' as const, title: 'Skip this occurrence', image: 'arrow.forward.to.line' }]
      : []),
    {
      id: 'date', title: 'Due date', image: 'calendar',
      children: [
        ...DATES.map(({ id, label, get }) => ({ id, title: label, checked: (task.dueDate ?? undefined) === get(now) })),
        { id: 'pickDate', title: 'Pick date…', image: 'calendar.badge.clock' },
      ],
    },
    {
      id: 'priority', title: 'Priority', image: 'exclamationmark.3',
      children: PRIORITIES.map(({ value, label }) => ({
        id: value, title: value === 'medium' ? 'Medium' : label, checked: task.priority === value,
      })),
    },
    { id: 'move', title: 'Move to…', image: 'folder' },
    { id: 'tags', title: 'Tags…', image: 'tag' },
    { id: 'delete', title: 'Delete', image: 'trash', destructive: true },
  ];
}

export function taskMenuPatch(action: TaskMenuCommand, now: Date): Partial<Task> | undefined {
  const date = DATES.find((d) => d.id === action);
  if (date) return { dueDate: date.get(now) };
  const priority = PRIORITIES.find((p) => p.value === action);
  if (priority) return { priority: priority.value };
}
