import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useReducer, useRef, useState } from 'react';
import { type FlatList, type GestureResponderEvent, type ListRenderItemInfo, Platform, Pressable, type RefreshControlProps, type StyleProp, Text, View, type ViewStyle, type ViewToken } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { LinearTransition, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { nativeTaskList } from '../../modules/task-list';
import { taskMenuActions, type TaskMenuCommand } from './taskMenuActions';
import { startOfDay } from '../data/dateUtils';
import { previewTaskDrop, taskDropPosition, type TaskDrag } from './taskDropPosition';
import ReorderableList, {
  type ReorderableListReorderEvent,
  useIsActive,
  useReorderableDrag,
} from 'react-native-reorderable-list';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { FINE_POINTER } from '../data/platform';
import { Task } from '../data/types';
import { TaskGroup } from '../data/viewOptions';
import type { ListStop } from '../data/listCursor';
import SectionHeader from './SectionHeader';
import { IconGrip } from '../icons/Icons';
import { useWindowResizing } from './useWindowSelector';
import { useFontScale } from '../theme/textScale';

/**
 * The task list as one virtualized, reorderable list.
 *
 * The list it replaces built every task up front: one draggable column per
 * group inside a plain scroll view. Anything that rebuilt it — opening a long
 * list, or regrouping, which gives every group a new key — paid for every task
 * at once, around 85 components apiece. Here group headers and rows are items
 * of a single FlatList, so only what is near the screen exists, and a regroup
 * re-keys a screenful of rows rather than all of them.
 *
 * The library does not know about groups. A drop is read back into one from
 * the rows it landed between, and one the screen turns away — a group that
 * can't take the row, or past the completed header — returns the row to where
 * it was.
 */

/**
 * What the cursor and the selection say about one row, as bits. It is the only
 * part of a row a key press in the list changes, so it travels as a number a
 * cell can compare: the two rows the cursor moved between re-render, and the
 * rest of the list doesn't.
 */
export const ROW_HIGHLIGHTED = 1;
export const ROW_SELECTED = 2;
/** Highlighted while the list isn't the one listening to the keyboard. */
export const ROW_MUTED = 4;

export interface RowRenderInfo {
  /** The group the row is drawn under; null for a completed row. */
  groupKey: string | null;
  /** Starts dragging this row, from its long press. Undefined for rows that cannot be dragged that way. */
  drag?: (e: GestureResponderEvent) => void;
  /**
   * Android's long press waits here until the list's pan has the touch, so a
   * menu never opens over a hold that can no longer become a drag. `touching`
   * is false if the finger lifted on the way, when there is nothing to drag.
   */
  whenHeld?: (start: (touching: boolean) => void) => void;
  /** `ROW_*` bits for this row. */
  mark: number;
  /** Drawn as a board card, which has no grip beside it to leave room for. */
  board?: boolean;
}

type Item =
  | { kind: 'header'; key: string; group: TaskGroup; collapsed: boolean; first: boolean }
  | { kind: 'completedHeader'; key: string; count: number; collapsed: boolean; first: boolean }
  | { kind: 'empty'; key: string }
  | {
      kind: 'task';
      key: string;
      task: Task;
      next: Task | undefined;
      /** Null for completed rows, which are never reordered. */
      groupKey: string | null;
      first: boolean;
      last: boolean;
    };

interface Props {
  groups: TaskGroup[];
  /** False shows the single group's rows with no header above them. */
  grouped: boolean;
  completed: Task[];
  isGroupCollapsed: (key: string) => boolean;
  toggleGroup: (key: string) => void;
  completedCollapsed: boolean;
  toggleCompleted: () => void;
  emptyText: string;
  /** Drawn in place of `emptyText` when there are no active rows. */
  emptyContent?: React.ReactElement | null;
  dragEnabled: boolean;
  onTaskAction: (task: Task, action: TaskMenuCommand) => void;
  onDragMove: () => void;
  /** Animate rows into place as the list changes. Off for a change of view. */
  animateLayout: boolean;
  /**
   * Both must keep their identity until something they draw from changes, other
   * than the marks they are handed: a cell re-renders when either is new.
   */
  renderRow: (task: Task, info: RowRenderInfo) => React.ReactNode;
  renderDivider: (task: Task, next: Task, completed: boolean, mark: number, nextMark: number) => React.ReactNode;
  /** `ROW_*` bits for a row; `groupKey` is null for a completed one. */
  rowMark: (id: string, groupKey: string | null) => number;
  /**
   * A row came to rest in `groupKey`, whose sequence is now `nextIds`.
   * `fromGroupKey` is the group it was picked up from, the same one unless
   * `acceptsDrop` let it cross.
   */
  onReorder: (
    groupKey: string,
    nextIds: string[],
    moved: { id: string; prevId: string | null; nextId: string | null },
    fromGroupKey: string
  ) => void;
  /** Whether row `id` may be dropped from group `from` into group `to`. Absent means never. */
  acceptsDrop?: (from: string, to: string, id: string) => boolean;
  /** How many rows a drag of this one, in this group, carries, for the badge on the lifted row. */
  dragCount?: (id: string, groupKey: string) => number;
  contentContainerStyle?: StyleProp<ViewStyle>;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  onScrollBeginDrag?: () => void;
  /**
   * The keyboard's cursor. Scrolled into sight when it moves onto a row that
   * isn't, and left alone when it is — a click never scrolls.
   */
  revealTaskId?: string | null;
  /** A folded group whose header has the cursor instead; revealed the same way. */
  cursorGroup?: string | null;
  /** The cursor is drawn in gray, the list not having the keyboard. */
  cursorMuted?: boolean;
  /** For `scrollLines`, which the screen calls for vim's ⌃E and ⌃Y. */
  handleRef?: React.Ref<VirtualTaskListHandle>;
  /**
   * After `scrollLines` takes the cursor's row off screen: the stop it should
   * move to, at the edge it went past, so it stays in sight as vim's does.
   */
  onCursorScrolledOff?: (stop: ListStop) => void;
}

export interface VirtualTaskListHandle {
  /** Scrolls by whole rows, down for a positive count, leaving the cursor be. */
  scrollLines: (lines: number) => void;
}

const LAYOUT = LinearTransition.duration(180);
const VIEWABILITY = { itemVisiblePercentThreshold: 100 };

export type VirtualTaskListRef = FlatList<Item>;

const VirtualTaskList = forwardRef<FlatList<Item>, Props>(function VirtualTaskList(
  {
    groups,
    grouped,
    completed,
    isGroupCollapsed,
    toggleGroup,
    completedCollapsed,
    toggleCompleted,
    emptyText,
    emptyContent,
    dragEnabled,
    onTaskAction,
    onDragMove,
    animateLayout,
    renderRow,
    renderDivider,
    rowMark,
    onReorder,
    acceptsDrop,
    dragCount,
    contentContainerStyle,
    refreshControl,
    onScrollBeginDrag,
    revealTaskId,
    cursorGroup,
    cursorMuted,
    handleRef,
    onCursorScrolledOff,
  },
  ref
) {
  const active = groups.reduce((n, g) => n + g.tasks.length, 0);
  const resizing = useWindowResizing();
  const fontScale = useFontScale();

  const [preview, setPreview] = useState<TaskDrag | null>(null);
  const moved = useSharedValue(false);
  const touching = useSharedValue(false);
  const pendingHold = useRef<((touching: boolean) => void) | null>(null);
  const whenHeld = useCallback((start: (touching: boolean) => void) => {
    pendingHold.current = start;
  }, []);
  const startHold = useCallback(() => {
    const start = pendingHold.current;
    pendingHold.current = null;
    start?.(touching.value);
  }, [touching]);
  const panGesture = useMemo(() => {
    // UIKit owns the entire press on iOS. A second recognizer would steal
    // the touch before the system could show the menu.
    if (nativeTaskList) return Gesture.Pan().enabled(false);
    if (FINE_POINTER) return Gesture.Pan();
    // Yield to scrolling and swiping before the hold. On Android keep the
    // menu until the finger moves deliberately, even after the pan activates.
    const pan = Gesture.Pan().activateAfterLongPress(400).failOffsetX([-5, 5]).failOffsetY([-5, 5]);
    if (Platform.OS === 'android') {
      // This extends an existing gesture. Explicit worklets keep the library's
      // layout measurements and gesture callbacks together on the UI thread.
      pan.onStart(() => {
        'worklet';
        moved.value = false;
        touching.value = true;
        scheduleOnRN(startHold);
      }).onTouchesUp(() => {
        'worklet';
        touching.value = false;
      }).onTouchesCancelled(() => {
        'worklet';
        touching.value = false;
      }).onChange(({ translationX, translationY }) => {
        'worklet';
        if (!moved.value && Math.hypot(translationX, translationY) > 10) {
          moved.value = true;
          scheduleOnRN(onDragMove);
        }
      });
    }
    return pan;
  }, [moved, touching, startHold, onDragMove]);

  const items = useMemo(() => {
    const out: Item[] = [];
    if (active === 0) out.push({ kind: 'empty', key: 'empty' });
    else {
      groups.forEach((group, gi) => {
        const headed = grouped || !!group.headed;
        const collapsed = headed && isGroupCollapsed(group.key);
        if (headed) out.push({ kind: 'header', key: `h:${group.key}`, group, collapsed, first: gi === 0 });
        if (collapsed) return;
        group.tasks.forEach((task, i) =>
          out.push({
            kind: 'task',
            // A task can sit in more than one group — two tags — so the group is
            // part of its key. JSON keeps both parts intact across UIKit's
            // string bridge without embedding a NUL in the key.
            key: JSON.stringify([group.key, task.id]),
            task,
            next: group.tasks[i + 1],
            groupKey: group.key,
            first: i === 0 && (headed || gi === 0),
            last: i === group.tasks.length - 1,
          })
        );
      });
    }
    if (completed.length > 0) {
      out.push({
        kind: 'completedHeader',
        key: 'h:completed',
        count: completed.length,
        collapsed: completedCollapsed,
        first: out.length === 0,
      });
      if (!completedCollapsed) {
        completed.forEach((task, i) =>
          out.push({
            kind: 'task',
            key: JSON.stringify([null, task.id]),
            task,
            next: completed[i + 1],
            groupKey: null,
            first: i === 0,
            last: i === completed.length - 1,
          })
        );
      }
    }
    return out;
  }, [active, groups, grouped, isGroupCollapsed, completed, completedCollapsed]);

  /**
   * Re-renders the list without changing its data.
   *
   * On a drop the library re-keys the cells it moved and counts on the new
   * order arriving in the same render to remount them in place. A drop that is
   * turned away changes no data, so nothing renders, and the lifted row stays
   * drawn wherever it was let go — over another group's header. Rendering
   * anyway remounts those cells at rest, which is the snap back.
   */
  const [, rejectDrop] = useReducer((n: number) => n + 1, 0);

  const handleReorder = ({ from, to }: ReorderableListReorderEvent) => {
    const moving = items[from];
    if (moving?.kind !== 'task' || moving.groupKey === null) {
      rejectDrop();
      return;
    }
    const fromKey = moving.groupKey;
    // Where the row came to rest, read off the rows it now sits between: the
    // group of the row above, or of the header above when it lands first in a
    // group. A folded group's header with nothing under it takes the row too.
    const rest = items.filter((_, i) => i !== from);
    const above = rest[to - 1];
    const below = rest[to];
    const toKey =
      above?.kind === 'task'
        ? above.groupKey
        : above?.kind === 'header'
        ? above.group.key
        : above === undefined && below?.kind === 'task'
        ? below.groupKey
        : null;
    if (toKey === null || (toKey !== fromKey && !acceptsDrop?.(fromKey, toKey, moving.task.id))) {
      rejectDrop();
      return;
    }

    const id = moving.task.id;
    const target = groups.find((g) => g.key === toKey);
    // The group's sequence with the row taken out, then put back where it
    // landed. A task can already be in the group it is dropped on — tagged both
    // — so it is taken out by id rather than by position.
    const ids = (target?.tasks ?? []).map((t) => t.id).filter((t) => t !== id);
    let at = 0;
    if (above?.kind === 'task' && above.groupKey === toKey) at = ids.indexOf(above.task.id) + 1;
    ids.splice(at, 0, id);
    onReorder(toKey, ids, { id, prevId: ids[at - 1] ?? null, nextId: ids[at + 1] ?? null }, fromKey);
  };

  const listRef = useRef<FlatList<Item> | null>(null);
  const setRefs = useCallback(
    (list: FlatList<Item> | null) => {
      listRef.current = list;
      if (typeof ref === 'function') ref(list);
      else if (ref) ref.current = list;
    },
    [ref]
  );
  /** Keys of the cells wholly on screen, as the list last reported them. */
  const onScreen = useRef<Set<string>>(new Set());
  /** Which edge `scrollLines` last scrolled past, until the list reports what's on screen after it. */
  const scrolledToward = useRef<1 | -1 | null>(null);
  /** The item the cursor is on, as its index into `items`. */
  const cursorIndex = (list: Item[]) =>
    cursorGroup
      ? list.findIndex((item) => item.kind === 'header' && item.group.key === cursorGroup)
      : revealTaskId
        ? list.findIndex((item) => item.kind === 'task' && item.groupKey !== null && item.task.id === revealTaskId)
        : -1;
  const latest = useRef({ items, cursorIndex, onCursorScrolledOff });
  latest.current = { items, cursorIndex, onCursorScrolledOff };
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<Item>[] }) => {
    onScreen.current = new Set(viewableItems.map((v) => v.key));
    const toward = scrolledToward.current;
    scrolledToward.current = null;
    const { items, cursorIndex, onCursorScrolledOff } = latest.current;
    const at = cursorIndex(items);
    if (!toward || !onCursorScrolledOff || at === -1 || onScreen.current.has(items[at].key)) return;
    followCursor(items.filter((item) => onScreen.current.has(item.key)), toward, onCursorScrolledOff);
  }).current;

  /**
   * On the web, what is on screen is read from the page rather than from what
   * the list reports. Those reports can arrive mid-way through the list
   * re-laying itself out after a jump — once, a single row from much further
   * down — and a held ⌃E or ⌃Y repeats faster than they settle, so steering by
   * them skipped to the end of the list. The rows near the screen are always on
   * the page, and their positions are what is actually shown.
   */
  const page = () => {
    const scroller = (listRef.current as unknown as { getScrollableNode?: () => HTMLElement } | null)?.getScrollableNode?.();
    if (!scroller) return null;
    const cells = Array.from(scroller.querySelectorAll<HTMLElement>('[data-list-item]'));
    const view = scroller.getBoundingClientRect();
    /** Where a cell sits against the visible part of the list. */
    const place = (cell: Element) => {
      const { top, bottom } = cell.getBoundingClientRect();
      return top < view.top ? 'above' : bottom > view.bottom ? 'below' : 'in';
    };
    const cellFor = (key: string) => cells.find((cell) => cell.dataset.listItem === key);
    return { scroller, cells, place, cellFor };
  };

  /**
   * Rows `scrollLinesOnWeb` has moved the cursor to since the cursor was last
   * revealed. Each was on screen when it was chosen, so revealing it has nothing
   * to do — and by the time the reveal runs, a held key may already have
   * scrolled past it, and bringing it back would undo those presses.
   */
  const followedTo = useRef(new Set<string>());

  const revealRequest = useRef<{ index: number; viewPosition: number; animated: false } | null>(null);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelReveal = useCallback(() => {
    if (revealTimer.current !== null) clearTimeout(revealTimer.current);
    revealTimer.current = null;
    revealRequest.current = null;
  }, []);
  const retryReveal = useCallback(() => {
    revealTimer.current = null;
    if (!revealRequest.current) return;
    listRef.current?.scrollToIndex(revealRequest.current);
    // A failed attempt synchronously schedules another pass after measurement.
    if (revealTimer.current === null) revealRequest.current = null;
  }, []);

  const scrollLinesOnWeb = (lines: number) => {
    cancelReveal();
    // Through `latest`: the handle is only rebuilt when the rows change, so its
    // own render's cursor can be long out of date.
    const { items, cursorIndex, onCursorScrolledOff } = latest.current;
    const shown = page();
    const row = shown?.cells.find((cell) => !cell.dataset.listItem!.startsWith('h:')) ?? shown?.cells[0];
    if (!shown || !row) return;
    shown.scroller.scrollTop += lines * row.getBoundingClientRect().height;
    const at = cursorIndex(items);
    if (at === -1 || !onCursorScrolledOff) return;
    const cursorCell = shown.cellFor(items[at].key);
    if (cursorCell && shown.place(cursorCell) === 'in') return;
    const inView = new Set(shown.cells.filter((cell) => shown.place(cell) === 'in').map((cell) => cell.dataset.listItem));
    followCursor(items.filter((item) => inView.has(item.key)), lines > 0 ? 1 : -1, (stop) => {
      const item = items.find((it) =>
        stop.taskId
          ? it.kind === 'task' && it.groupKey === stop.groupKey && it.task.id === stop.taskId
          : it.kind === 'header' && it.group.key === stop.groupKey
      );
      if (item) followedTo.current.add(item.key);
      onCursorScrolledOff(stop);
    });
  };

  useImperativeHandle(
    handleRef,
    () => ({
      scrollLines: (lines: number) => {
        if (Platform.OS === 'web') return scrollLinesOnWeb(lines);
        const first = items.findIndex((item) => onScreen.current.has(item.key));
        if (first === -1 || lines === 0) return;
        // Past the end there is nothing to bring up.
        if (lines > 0 && onScreen.current.has(items[items.length - 1].key)) return;
        const index = Math.max(0, Math.min(items.length - 1, first + lines));
        if (index === first) return;
        scrolledToward.current = lines > 0 ? 1 : -1;
        listRef.current?.scrollToIndex({ index, viewPosition: 0, animated: false });
      },
    }),
    [items]
  );

  /**
   * The row the cursor is on. A reveal starts only when this changes: the rows
   * also change under a sync from another device, and that must not pull the
   * list back to a cursor it was scrolled away from.
   */
  const cursorAt = cursorIndex(items);
  const cursorKey = cursorAt === -1 ? null : items[cursorAt].key;

  useEffect(() => {
    const followed = followedTo.current;
    followedTo.current = new Set();
    const index = cursorKey === null ? -1 : items.findIndex((item) => item.key === cursorKey);
    if (index === -1 || followed.has(items[index].key)) return;
    const shown = Platform.OS === 'web' ? page() : null;
    const cell = shown?.cellFor(items[index].key);
    const at = cell ? shown!.place(cell) : null;
    if (at ? at === 'in' : onScreen.current.has(items[index].key)) return;
    // Above what's on screen comes in at the top; below, at the bottom — the
    // least scrolling that shows it, as a Mac list scrolls.
    const above = at ? at === 'above' : index < items.findIndex((item) => onScreen.current.has(item.key));
    revealRequest.current = { index, viewPosition: above ? 0 : 1, animated: false };
    retryReveal();
    // A pending keyboard jump must not fight a wheel, touch or pointer gesture.
    const scroller = shown?.scroller;
    scroller?.addEventListener('wheel', cancelReveal, { passive: true });
    scroller?.addEventListener('touchstart', cancelReveal, { passive: true });
    scroller?.addEventListener('pointerdown', cancelReveal, { passive: true });
    return () => {
      cancelReveal();
      scroller?.removeEventListener('wheel', cancelReveal);
      scroller?.removeEventListener('touchstart', cancelReveal);
      scroller?.removeEventListener('pointerdown', cancelReveal);
    };
  }, [cursorKey]);

  // A reveal still on its way follows its row as rows around it come and go.
  useEffect(() => {
    const request = revealRequest.current;
    if (!request || cursorKey === null) return;
    const index = items.findIndex((item) => item.key === cursorKey);
    if (index === -1) cancelReveal();
    else request.index = index;
  }, [items]);

  // Read only once a row is lifted, so the cells get one function for good
  // rather than a new one — and a re-render — each time the selection moves.
  const latestDragCount = useRef(dragCount);
  latestDragCount.current = dragCount;
  const hasDragCount = !!dragCount;
  const stableDragCount = useMemo(
    () => (hasDragCount ? (id: string, groupKey: string) => latestDragCount.current?.(id, groupKey) ?? 1 : undefined),
    [hasDragCount]
  );

  const renderCell = (item: Item) => {
    switch (item.kind) {
      case 'empty':
        return emptyContent ?? <EmptyCell text={emptyText} />;
      case 'header':
        return (
          <HeaderCell
            itemKey={item.key}
            first={item.first}
            label={item.group.label}
            count={item.group.tasks.length}
            color={item.group.color}
            collapsed={item.collapsed}
            onToggle={() => toggleGroup(item.group.key)}
            current={item.group.key === cursorGroup}
            muted={cursorMuted}
          />
        );
      case 'completedHeader':
        return (
          <HeaderCell
            itemKey={item.key}
            first={item.first}
            label={`Completed · ${item.count}`}
            collapsed={item.collapsed}
            onToggle={toggleCompleted}
          />
        );
      case 'task':
        return (
          <TaskCell
            item={item}
            draggable={!nativeTaskList && dragEnabled && item.groupKey !== null}
            renderRow={renderRow}
            renderDivider={renderDivider}
            dragCount={stableDragCount}
            whenHeld={whenHeld}
            mark={rowMark(item.task.id, item.groupKey)}
            nextMark={item.next ? rowMark(item.next.id, item.groupKey) : 0}
          />
        );
    }
  };

  const data = useMemo(() => previewTaskDrop(items, preview), [items, preview]);
  const today = startOfDay(new Date()).getTime();
  const renderItem = ({ item }: ListRenderItemInfo<Item>) => {
    const cell = renderCell(item);
    if (!nativeTaskList || item.kind === 'empty') return cell;
    return (
      <NativeCell item={item} enabled={dragEnabled} lifted={preview?.source === item.key} today={today}>
        {cell}
      </NativeCell>
    );
  };

  const list = (
    <ReorderableList
      // Rebuilt when the system text size changes. React Native re-measures the
      // text itself, but rows already laid out keep their old heights and spacing
      // until something rebuilds them, which until now was a relaunch.
      key={fontScale}
      ref={setRefs}
      data={data}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      onReorder={handleReorder}
      panGesture={panGesture}
      dragEnabled={!nativeTaskList && dragEnabled}
      shouldUpdateActiveItem={!!dragCount}
      // Not while the window is being resized: every row changes width on every
      // frame of the drag, and each change would start a layout animation of its own.
      //
      // Never on the web, where a layout animation measures its row in the DOM as
      // the change commits: every row on screen forces a layout of its own, one
      // after another, and completing a task spent most of a second on it.
      itemLayoutAnimation={animateLayout && !resizing && Platform.OS !== 'web' ? LAYOUT : undefined}
      contentContainerStyle={contentContainerStyle}
      refreshControl={refreshControl}
      onTouchStart={() => {
        // A hold whose pan gave up must not be picked up by the next touch.
        pendingHold.current = null;
      }}
      onScrollBeginDrag={() => {
        cancelReveal();
        onScrollBeginDrag?.();
      }}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={VIEWABILITY}
      // An estimated offset can be clamped to the measured tail. Keep the
      // requested row until successive windows have rendered and measured it.
      onScrollToIndexFailed={({ averageItemLength, index }) => {
        listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
        if (revealRequest.current && revealTimer.current === null) {
          revealTimer.current = setTimeout(retryReveal, 50);
        }
      }}
      keyboardShouldPersistTaps="handled"
      // Enough to cover a fast flick on a long list without building it all.
      initialNumToRender={16}
      windowSize={7}
    />
  );

  if (!nativeTaskList) return list;
  return (
    <nativeTaskList.List
      style={{ flex: 1 }}
      onTaskAction={({ nativeEvent: { source, action } }) => {
        const item = items.find((row) => row.key === source);
        if (dragEnabled && item?.kind === 'task') onTaskAction(item.task, action);
      }}
      onTaskDrag={({ nativeEvent: drag }) => {
        setPreview(dragEnabled && drag.phase === 'hover' ? drag : null);
        if (!dragEnabled || drag.phase !== 'drop') return;
        const position = taskDropPosition(items, drag);
        if (position && position.from !== position.to) handleReorder(position);
      }}
    >
      {list}
    </nativeTaskList.List>
  );
});

export default VirtualTaskList;

/**
 * Moves the cursor that scrolling took off screen to the edge it went past:
 * scrolling down takes it off the top, so it comes to the first stop on screen;
 * scrolling up, to the last.
 */
function followCursor(visible: Item[], toward: 1 | -1, onCursorScrolledOff: (stop: ListStop) => void) {
  const stops = toward > 0 ? visible : [...visible].reverse();
  for (const item of stops) {
    if (item.kind === 'task' && item.groupKey !== null) return onCursorScrolledOff({ taskId: item.task.id, groupKey: item.groupKey });
    if (item.kind === 'header' && item.collapsed) return onCursorScrolledOff({ taskId: null, groupKey: item.group.key });
  }
}

/** Marks a cell on the web for `scrollLinesOnWeb` to find; nothing elsewhere. */
const listItemData = (key: string) => (Platform.OS === 'web' ? ({ dataSet: { listItem: key } } as object) : null);

function sameGroup(item: Item | undefined, groupKey: string): boolean {
  return item?.kind === 'task' && item.groupKey === groupKey;
}

const keyExtractor = (item: Item) => item.key;

function EmptyCell({ text }: { text: string }) {
  const styles = useStyles();
  return <Text style={styles.empty}>{text}</Text>;
}

const HeaderCell = memo(function HeaderCell({
  itemKey,
  first,
  label,
  count,
  color,
  collapsed,
  onToggle,
  current,
  muted,
}: {
  itemKey: string;
  first: boolean;
  label: string;
  count?: number;
  color?: string;
  collapsed: boolean;
  onToggle: () => void;
  current?: boolean;
  muted?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.header, first && styles.headerFirst]} {...listItemData(itemKey)}>
      <SectionHeader
        label={label}
        count={count}
        color={color}
        collapsed={collapsed}
        onToggle={onToggle}
        current={current}
        muted={muted}
      />
    </View>
  );
});

/** Keep the menu definitions stable as the gap moves through mounted rows. */
function NativeCell({ item, enabled, lifted, today, children }: {
  item: Exclude<Item, { kind: 'empty' }>;
  enabled: boolean;
  lifted: boolean;
  today: number;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const task = item.kind === 'task' ? item.task : null;
  const actions = useMemo(() => enabled && task ? taskMenuActions(task, new Date(today)) : [], [enabled, task, today]);
  const completed = item.kind === 'completedHeader' || (item.kind === 'task' && item.groupKey === null);
  if (!nativeTaskList) return null;
  return (
    <nativeTaskList.Cell
      rowKey={item.key}
      actions={actions}
      draggable={enabled && !!task && !completed}
      completedSection={completed}
      style={[task && styles.nativeRow, lifted && styles.lifted]}
    >
      {children}
    </nativeTaskList.Cell>
  );
}

/**
 * Memoized: the list re-renders on every move of the cursor, and a cell whose
 * task, marks and renderers are what they were has nothing new to draw.
 */
const TaskCell = memo(function TaskCell({
  item,
  draggable,
  renderRow,
  renderDivider,
  dragCount,
  whenHeld,
  mark,
  nextMark,
}: {
  item: Extract<Item, { kind: 'task' }>;
  draggable: boolean;
  renderRow: Props['renderRow'];
  renderDivider: Props['renderDivider'];
  dragCount?: (id: string, groupKey: string) => number;
  whenHeld: RowRenderInfo['whenHeld'];
  mark: number;
  nextMark: number;
}) {
  const styles = useStyles();
  const drag = useReorderableDrag();
  const completed = item.groupKey === null;
  // With a pointer the row is picked up by a grip that appears on hover, as it
  // was before; a touchscreen holds the row itself.
  const handle = draggable && FINE_POINTER;
  const [hovered, setHovered] = useState(false);
  const startDrag = useCallback(() => drag(), [drag]);

  return (
    <View
      {...listItemData(item.key)}
      style={[styles.cell, item.first && styles.cellFirst, item.last && styles.cellLast]}
      onPointerEnter={handle ? () => setHovered(true) : undefined}
      onPointerLeave={handle ? () => setHovered(false) : undefined}
    >
      {renderRow(item.task, {
        groupKey: item.groupKey,
        drag: draggable && !FINE_POINTER ? startDrag : undefined,
        whenHeld,
        mark,
      })}
      {!item.last && item.next && renderDivider(item.task, item.next, completed, mark, nextMark)}
      {handle && hovered && (
        <View style={styles.handleSlot}>
          <Pressable onPressIn={startDrag} style={styles.handle} accessibilityLabel="Drag to reorder">
            <IconGrip />
          </Pressable>
        </View>
      )}
      {dragCount && item.groupKey !== null && (
        <DragCountBadge id={item.task.id} groupKey={item.groupKey} dragCount={dragCount} />
      )}
    </View>
  );
});

/** Split out so only the lifted row, not every row, reads the active state. */
function DragCountBadge({
  id,
  groupKey,
  dragCount,
}: {
  id: string;
  groupKey: string;
  dragCount: (id: string, groupKey: string) => number;
}) {
  const styles = useStyles();
  const activeRow = useIsActive();
  const count = activeRow ? dragCount(id, groupKey) : 1;
  if (count <= 1) return null;
  return (
    <View pointerEvents="none" style={styles.count}>
      <Text style={styles.countText}>{count}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  empty: {
    textAlign: 'center',
    marginTop: 32,
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    color: c.textTertiary,
  },
  /** The gap between groups, then the gap between a header and its card. */
  header: {
    marginHorizontal: 6,
    paddingTop: FINE_POINTER ? 8 : 12,
    paddingBottom: FINE_POINTER ? 0 : 2,
  },
  headerFirst: {
    paddingTop: 0,
  },
  // The system rounds the preview at the bounds of the native view. Keep
  // the page margins outside it so a middle row lifts with rounded ends too.
  nativeRow: { marginHorizontal: 12 },
  lifted: { opacity: 0 },
  /**
   * One slice of a card. A group's rows used to share a single bordered, rounded
   * view; each row now draws its own part of that outline, and the first and
   * last close it off.
   */
  cell: {
    position: 'relative',
    marginHorizontal: nativeTaskList ? 0 : FINE_POINTER ? 8 : 12,
    backgroundColor: c.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: c.border,
    overflow: 'hidden',
  },
  cellFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: FINE_POINTER ? 10 : 12,
    borderTopRightRadius: FINE_POINTER ? 10 : 12,
  },
  cellLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: FINE_POINTER ? 10 : 12,
    borderBottomRightRadius: FINE_POINTER ? 10 : 12,
  },
  handleSlot: {
    position: 'absolute',
    right: 2,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  handle: {
    paddingHorizontal: 5,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: c.surface,
  },
  count: {
    position: 'absolute',
    right: 34,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  countText: {
    overflow: 'hidden',
    minWidth: 20,
    textAlign: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: c.inverseSurface,
    color: c.inverseText,
    fontFamily: fonts.sansSemiBold,
    fontSize: 11.5,
  },
}));
