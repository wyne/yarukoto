import { useTasks } from '../data/TaskContext';
import { clearDateLabel } from '../data/reminders';
import { COMPLETED_KEY, GroupDimension, SortBy, TaskGroup, columnDrop } from '../data/viewOptions';
import { showKeyHint } from '../navigation/keyHint';

interface Options {
  /** The groups on screen: a list's sections or a board's columns. */
  groups: TaskGroup[];
  /** What the groups stand for, which is what a drop between them sets. */
  dimension: GroupDimension;
  /** The view's key, which arrangements under a sort are recorded against. */
  viewKey: string;
  sortBy: SortBy;
  /** The selected task ids, for carrying a selection along with a drag. */
  selection: string[];
  isSelected: (id: string) => boolean;
  clearSelection: () => void;
}

/**
 * Drag-and-drop between and within groups, for every layout that draws them.
 *
 * A list and a board are two ways of drawing the same groups, so a drop has to
 * mean the same thing in both: the same order written, the same field set by
 * landing in another group, the same selection carried. Keeping that in one
 * place is what stops the two layouts from drifting apart.
 */
export function useGroupDrop({ groups, dimension, viewKey, sortBy, selection, isSelected, clearSelection }: Options) {
  const { state, updateTask, toggleComplete, completeTasks, reorderTasks, setArrangement } = useTasks();

  /**
   * The tasks a drag of row `id` in `groupKey` carries. Grabbing a row that is
   * part of a selection takes the selected rows in the same group along;
   * selected rows under other groups stay where they are, and the badge on the
   * lifted row counts only what is coming.
   */
  const movingIdsFor = (id: string, groupKey: string): string[] => {
    const group = groups.find((g) => g.key === groupKey);
    if (!group || !isSelected(id) || selection.length < 2) return [id];
    return group.tasks.filter((t) => selection.includes(t.id)).map((t) => t.id);
  };

  /** Whether group `to` takes what a drag of `id` out of `from` is carrying. Asks only. */
  const accepts = (from: string, to: string, id: string) => {
    if (from === to) return true;
    const now = new Date();
    const moving = movingIdsFor(id, from).map((m) => state.tasks.find((t) => t.id === m));
    return moving.every((t) => !!t && columnDrop(t, from, to, dimension, now) !== null);
  };

  /** `accepts`, for a drop being made: a refusal that has a reason says where to go instead. */
  const acceptsDrop = (from: string, to: string, id: string) => {
    const moving = movingIdsFor(id, from).map((m) => state.tasks.find((t) => t.id === m));
    const accepted = from !== to && accepts(from, to, id);
    // No date turns away a task whose repeat or reminders would go with the
    // date; point at the button that says so.
    if (!accepted && dimension === 'date' && to === 'nodate') {
      const label = moving.map((t) => t && clearDateLabel(t)).find(Boolean);
      if (label) showKeyHint(`Use “${label}” in the task`);
    }
    return accepted;
  };

  /**
   * A drag ended with the order of `groupKey` changed. `nextIds` is that group's
   * new sequence, and `moved` the row that was dragged with its new neighbours.
   */
  const handleReorder = (
    groupKey: string,
    nextIds: string[],
    moved: { id: string; prevId: string | null; nextId: string | null },
    fromGroupKey: string
  ) => {
    // Grabbing anything outside the selection drops the selection first, so a
    // stray drag can never quietly rearrange rows you had picked out earlier.
    const movingIds = movingIdsFor(moved.id, fromGroupKey);
    if (movingIds.length === 1 && selection.length > 0 && !isSelected(moved.id)) {
      clearSelection();
    }

    // Completed is ordered by when each task was done, which a drag can't change.
    if (groupKey !== COMPLETED_KEY) {
      // The library reports the neighbours of the one row it dragged, which may
      // themselves be moving. Re-derive them from the sequence with the whole
      // group taken out, so they are the rows the group is landing between.
      const moving = new Set(movingIds);
      const remaining = nextIds.filter((id) => !moving.has(id));
      const at = nextIds.slice(0, nextIds.indexOf(moved.id)).filter((id) => !moving.has(id)).length;
      const prevId = remaining[at - 1] ?? null;
      const nextId = remaining[at] ?? null;

      // Custom order is a property of the tasks themselves. Every other sort
      // records the arrangement against this view and group instead, leaving the
      // tasks — and so every other view — untouched.
      if (sortBy === 'manual') reorderTasks(movingIds, prevId, nextId);
      else {
        const sequence = [...remaining.slice(0, at), ...movingIds, ...remaining.slice(at)];
        setArrangement(viewKey, sortBy, groupKey, sequence);
      }
    }

    // Landing in another group sets what that group stands for. Each task gets
    // its own change, since a tag swap keeps whatever other tags it has.
    if (groupKey !== fromGroupKey) {
      const now = new Date();
      const completing: string[] = [];
      for (const id of movingIds) {
        const task = state.tasks.find((t) => t.id === id);
        const drop = task && columnDrop(task, fromGroupKey, groupKey, dimension, now);
        if (!drop) continue;
        if (drop.complete) completing.push(id);
        else if (drop.reopen) {
          toggleComplete(id);
          if (Object.keys(drop.patch).length > 0) updateTask(id, drop.patch);
        } else updateTask(id, drop.patch);
      }
      // One action, so one Undo puts back every card dropped together.
      if (completing.length > 0) completeTasks(completing);
    }
  };

  return { movingIdsFor, accepts, acceptsDrop, handleReorder };
}
