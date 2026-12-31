import type { Subtask, Task } from './types';

/**
 * What a recorded revision says happened. Shared so the server's daily counts and
 * the app's activity list describe the same revision the same way: a bar in the
 * graph is as tall as the number of entries listed under that day.
 */

/** What an activity entry records; a revision can expand into more than one. */
export type ActivityKind = 'create' | 'edit' | 'complete' | 'delete' | 'restore' | 'reopen';

/**
 * The quick filters above the activity list. Each undo-shaped kind rides with
 * the action it reverses, so "Deleted" still shows a delete that was restored.
 */
export type ActivityFilter = 'create' | 'edit' | 'complete' | 'delete';

/** How many entries of each filter one day holds. */
export type ActivityCounts = Record<ActivityFilter, number>;

export interface ActivityDay extends ActivityCounts {
  /** ISO date, in the time zone the counts were asked for in. */
  date: string;
}

export function activityFilterOf(kind: ActivityKind): ActivityFilter {
  switch (kind) {
    case 'reopen':
      return 'complete';
    case 'restore':
      return 'delete';
    default:
      return kind;
  }
}

function sameSubtasks(a: Subtask[], b: Subtask[]): boolean {
  const title = (subtask: Subtask) => subtask.title.replace(/\s+/g, ' ').trim() || 'Untitled';
  return (
    a.length === b.length &&
    a.every((subtask, i) => subtask.id === b[i].id && subtask.done === b[i].done && title(subtask) === title(b[i]))
  );
}

/** Whether anything the activity list names as an edit differs between two snapshots. */
export function taskEdited(task: Task, previous: Task): boolean {
  return (
    task.title !== previous.title ||
    task.notes !== previous.notes ||
    task.priority !== previous.priority ||
    task.dueDate !== previous.dueDate ||
    task.dueTime !== previous.dueTime ||
    task.listId !== previous.listId ||
    task.order !== previous.order ||
    JSON.stringify(task.tags) !== JSON.stringify(previous.tags) ||
    !sameSubtasks(previous.subtasks, task.subtasks)
  );
}

/** The entries one revision expands into, in the order they are listed. */
export function activityKinds(op: string, task: Task, previous: Task | null): ActivityKind[] {
  const kinds: ActivityKind[] = [];
  if (op === 'create') {
    // Older servers recorded only the final snapshot when a task was created
    // and changed again before its first sync. Expand those combined revisions
    // so existing history is useful too; newer servers emit separate rows.
    if (task.deletedAt) kinds.push('delete');
    if (task.completed) kinds.push('complete');
    kinds.push('create');
    return kinds;
  }
  if (op === 'delete' || task.deletedAt) return ['delete'];
  if (op === 'restore') return ['restore'];
  if (previous && !previous.completed && task.completed) kinds.push('complete');
  if (previous && previous.completed && !task.completed) kinds.push('reopen');
  // A revision that changed nothing the list can name is still an edit.
  if (kinds.length === 0 || (previous && taskEdited(task, previous))) kinds.push('edit');
  return kinds;
}
