export interface TaskDrag {
  phase: 'hover' | 'drop' | 'cancel';
  source: string;
  anchor: string;
  after: boolean;
}

/**
 * UIKit reports neighbours, since a sync can change indices while a finger
 * is down. Resolve against the real list, never against the animated preview.
 * A missing neighbour cancels the drop instead of moving a different task.
 */
export function taskDropPosition(items: readonly { key: string }[], { source, anchor, after }: TaskDrag) {
  const from = items.findIndex((item) => item.key === source);
  const other = items.findIndex((item) => item.key === anchor);
  if (from < 0 || other < 0 || from === other) return null;
  return { from, to: other + (after ? 1 : 0) - (from < other ? 1 : 0) };
}

export function previewTaskDrop<T extends { key: string }>(items: T[], drag: TaskDrag | null): T[] {
  if (!drag) return items;
  const position = taskDropPosition(items, drag);
  if (!position || position.from === position.to) return items;
  const preview = items.slice();
  preview.splice(position.from, 1);
  preview.splice(position.to, 0, items[position.from]);
  return preview;
}
