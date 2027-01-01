import React from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, StyleProp, Text, View, ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { FINE_POINTER } from '../../data/platform';
import { alpha, priorityColor } from '../../theme/colors';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { addDays, dayNumber, formatTime24to12, fromISODate, isSameDay, toISODate, weekdayShort } from '../../data/dateUtils';
import { ListDef, Task } from '../../data/types';
import { dayTargetId } from '../../drag/hitTest';
import { useDropTarget } from '../../drag/useDropTarget';
import { useDraggable } from '../../drag/useDraggable';
import { DragPayload, taskIdsFromDrag, useDragActive, useDragOverDay } from '../../drag/DragContext';
import { useDragSource } from '../../drag/dragSource';
import { settleSlot } from './columnPaging';

const INSERT_GAP = 6;
const INSERT_LINE_HEIGHT = 2;

const COLUMN_GAP = 4;
const EDGE_PADDING = 12;
/** Days kept drawn past each edge, so a fast swipe has columns to bring in. */
const SPARE_DAYS = 2;
/** How far the columns move before the ones past the edge are fully drawn. */
const REVEAL_TRAVEL = 16;
/** A finger that has held still this long has stopped, whatever speed it last had. */
const STOPPED_MS = 100;
/** Critically damped: carries the finger's speed on and stops without a bounce. */
const SETTLE = { mass: 1, damping: 30, stiffness: 225, overshootClamping: true };
const NO_TASKS: Task[] = [];

interface Props {
  startDate: Date;
  onShiftDays: (delta: number) => void;
  /** Kept on the day at the left edge, with the fraction it is scrolled past, for the month's band. */
  leadDay?: SharedValue<number>;
  selectedDate: Date;
  today: Date;
  byDate: Map<string, Task[]>;
  lists: ListDef[];
  /** How many day columns to show. Defaults to a full week. */
  dayCount?: number;
  onSelectDate: (date: Date) => void;
  onDropTask: (taskIds: string[], iso: string, beforeId?: string | null) => void;
  onOpenTask: (taskId: string) => void;
  /** Custom sorting allows drops to choose a position inside the day. */
  reorderable?: boolean;
  /** Completed tasks are forced below active tasks, so their insertion slots are separate. */
  draggingCompleted?: boolean;
  /**
   * How far the grid holds off the bottom of the screen. A column is a bordered
   * box with a header, so unlike a list it can't run under the system tab bar
   * and be read as scrolling beneath it — it just looks cut off.
   */
  bottomInset?: number;
  /**
   * Room under the last chip in a column, for what floats over the grid inside
   * that inset — the task FAB, which otherwise covers the end of a full day.
   */
  bottomClearance?: number;
}

/**
 * Adjacent day columns for the Plan view — seven for a week, or a shorter run for
 * the multi-day view. Same `day:<iso>` drop targets as MonthGrid, so this needed no
 * new drag code — and its columns-per-day shape is what Phase 3's time slots subdivide.
 *
 * On a touchscreen the columns are a track that follows the finger and settles on
 * whole days. Each is placed by a slot number that only counts days along the track,
 * so days coming into reach mount at one end and drop off the other while every
 * column on screen keeps its coordinates. A date changed from outside — a day picked
 * in the month, Today — moves no slot: the same ones simply hold different dates.
 */
export default function WeekGrid({
  startDate,
  onShiftDays,
  leadDay,
  selectedDate,
  today,
  byDate,
  lists,
  dayCount = 7,
  onSelectDate,
  onDropTask,
  onOpenTask,
  reorderable = false,
  draggingCompleted = false,
  bottomInset = 0,
  bottomClearance = 0,
}: Props) {
  const styles = useStyles();
  const listColors = React.useMemo(
    () => new Map(lists.filter((list) => !list.deletedAt).map((list) => [list.id, list.color])),
    [lists]
  );

  const dragging = useDragActive();
  const [width, setWidth] = React.useState(0);
  // A pointer doesn't swipe, so there the columns are laid out as a plain row.
  const swipeable = !FINE_POINTER && width > 0;
  const columnWidth = (width - EDGE_PADDING * 2 - COLUMN_GAP * (dayCount - 1)) / dayCount;
  const stride = swipeable ? columnWidth + COLUMN_GAP : 0;

  /** The slot `startDate` is in: where the track rests. */
  const [page, setPage] = React.useState(0);
  /** The slot at the left edge right now, which mid-swipe is ahead of `page`. */
  const [viewSlot, setViewSlot] = React.useState(0);

  const scrollX = useSharedValue(0);
  const strideX = useSharedValue(0);
  /** `page` as the gesture knows it, so a second swipe needn't wait for a render. */
  const restSlot = useSharedValue(0);
  const grabbedX = useSharedValue(0);
  const movedAt = useSharedValue(0);

  // Only for a rotation, a resize or another number of columns. A swipe leaves the
  // track where it landed, and writing its position again would race the render.
  React.useLayoutEffect(() => {
    strideX.value = stride;
    scrollX.value = -restSlot.value * stride;
  }, [stride, strideX, scrollX, restSlot]);

  useAnimatedReaction(
    () => (strideX.value > 0 ? Math.round((0 - scrollX.value) / strideX.value) : null),
    (slot, previous) => {
      if (slot !== null && previous !== null && slot !== previous) scheduleOnRN(setViewSlot, slot);
    }
  );

  // A swipe moves the start date and its slot together, so this stands still through
  // one and the band can't jump when the new date is rendered.
  const slotZeroDay = dayNumber(startDate) - page;
  useAnimatedReaction(
    () => slotZeroDay + (strideX.value > 0 ? (0 - scrollX.value) / strideX.value : restSlot.value),
    (day) => {
      if (leadDay) leadDay.value = day;
    },
    [slotZeroDay, leadDay]
  );

  const shiftDays = (delta: number) => {
    setPage((slot) => slot + delta);
    onShiftDays(delta);
  };

  const swipe = Gesture.Pan()
    .enabled(!FINE_POINTER && !dragging)
    .maxPointers(1)
    .activeOffsetX([-20, 20])
    .failOffsetY([-15, 15])
    .onStart((e) => {
      // Takes hold wherever the columns are, still settling or not, and without
      // jumping by the distance it took to recognize the swipe.
      cancelAnimation(scrollX);
      grabbedX.value = scrollX.value - e.translationX;
      movedAt.value = performance.now();
    })
    .onUpdate((e) => {
      scrollX.value = grabbedX.value + e.translationX;
      movedAt.value = performance.now();
    })
    .onEnd((e, success) => {
      const from = restSlot.value;
      // The browser reports the speed of the last movement, however long ago it was.
      const velocity = success && performance.now() - movedAt.value < STOPPED_MS ? e.velocityX : 0;
      const to = success
        ? settleSlot({
            scrollX: scrollX.value,
            velocityX: velocity,
            stride: strideX.value,
            restSlot: from,
            maxThrow: dayCount,
          })
        : from;
      restSlot.value = to;
      scrollX.value = withSpring(-to * strideX.value, { ...SETTLE, velocity });
      // The dates change hands now rather than on landing, so a swipe that interrupts
      // this one starts from the day it is headed to.
      if (to !== from) scheduleOnRN(shiftDays, to - from);
    });

  const spare = swipeable ? SPARE_DAYS : 0;
  const firstSlot = (swipeable ? viewSlot : page) - spare;
  const slots = Array.from({ length: dayCount + spare * 2 }, (_, i) => firstSlot + i);

  return (
    <GestureDetector gesture={swipe} touchAction="pan-y">
      <View
        style={[styles.week, !!bottomInset && { paddingBottom: bottomInset }]}
        onLayout={FINE_POINTER ? undefined : (event) => setWidth(event.nativeEvent.layout.width)}
      >
        <View style={styles.track}>
          {slots.map((slot) => {
            const iso = toISODate(addDays(startDate, slot - page));
            const settled = slot >= page && slot < page + dayCount;
            return (
              <ColumnFrame
                // Both: a swipe changes neither, and a date changed from outside
                // starts the column afresh rather than carrying it across.
                key={`${slot}:${iso}`}
                settled={settled}
                scrollX={scrollX}
                restX={-page * stride}
                style={
                  swipeable
                    ? [styles.placed, { left: EDGE_PADDING + slot * stride, width: columnWidth }]
                    : styles.shared
                }
              >
                <DayColumn
                  iso={iso}
                  today={today}
                  selectedDate={selectedDate}
                  tasks={byDate.get(iso) ?? NO_TASKS}
                  listColors={listColors}
                  onSelectDate={onSelectDate}
                  onDropTask={onDropTask}
                  onOpenTask={onOpenTask}
                  // Off screen, a column can still sit under whatever is beside the
                  // grid, and would take a drop meant for that.
                  droppable={settled}
                  reorderable={reorderable}
                  draggingCompleted={draggingCompleted}
                  bottomClearance={bottomClearance}
                  showSelectedBadge={dayCount === 1}
                />
              </ColumnFrame>
            );
          })}
        </View>
      </View>
    </GestureDetector>
  );
}

/**
 * Places one day on the track. Each column moves itself rather than riding on one
 * long moving view: that view would soon be scrolled clear of its own bounds, and
 * Android doesn't pass a touch through a parent it falls outside, so the lists in
 * the columns would stop scrolling.
 *
 * At rest the days past the edge are hidden, or a sliver of each would show in the
 * padding at the screen's edge.
 */
function ColumnFrame({
  settled,
  scrollX,
  restX,
  style,
  children,
}: {
  settled: boolean;
  scrollX: SharedValue<number>;
  /** Where the track is when it is at rest. */
  restX: number;
  style: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  // One animated style whichever the column is, so becoming visible can't leave the
  // opacity it was hidden with behind.
  const moving = useAnimatedStyle(
    () => ({
      opacity: settled ? 1 : Math.min(1, Math.abs(scrollX.value - restX) / REVEAL_TRAVEL),
      transform: [{ translateX: scrollX.value }],
    }),
    [settled, restX]
  );
  return (
    <Animated.View aria-hidden={!settled} pointerEvents={settled ? 'auto' : 'none'} style={[style, moving]}>
      {children}
    </Animated.View>
  );
}

interface ColProps {
  iso: string;
  today: Date;
  selectedDate: Date;
  tasks: Task[];
  listColors: Map<string, string>;
  onSelectDate: (d: Date) => void;
  onDropTask: (taskIds: string[], iso: string, beforeId?: string | null) => void;
  onOpenTask: (taskId: string) => void;
  droppable: boolean;
  reorderable: boolean;
  draggingCompleted: boolean;
  bottomClearance: number;
  showSelectedBadge: boolean;
}

/** Memoized so that a day coming into reach mid-swipe draws only itself. */
const DayColumn = React.memo(function DayColumn({
  iso,
  today,
  selectedDate,
  tasks,
  listColors,
  onSelectDate,
  onDropTask,
  onOpenTask,
  droppable,
  reorderable,
  draggingCompleted,
  bottomClearance,
  showSelectedBadge,
}: ColProps) {
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  const selectedBg = alpha(accent, 0.16);
  const date = fromISODate(iso);
  const isToday = isSameDay(date, today);
  const isSelected = showSelectedBadge && isSameDay(date, selectedDate) && !isToday;
  // The column, not the slot, is what says *where* a task is headed: with granular
  // placement the hovered target is an insertion line inside the column, so ask
  // about the day rather than about this View's own drop target.
  const isDropDay = useDragOverDay(iso, 'cols');
  // A task being dragged between columns must not scroll the column it left.
  const dragging = useDragActive();
  const [chipLayouts, setChipLayouts] = React.useState<Record<string, ChipLayout>>({});

  React.useEffect(() => {
    const ids = new Set(tasks.map((task) => task.id));
    setChipLayouts((prev) => {
      const next: Record<string, ChipLayout> = {};
      let changed = false;
      for (const id of ids) {
        const layout = prev[id];
        if (layout) next[id] = layout;
      }
      if (Object.keys(prev).length !== Object.keys(next).length) changed = true;
      return changed ? next : prev;
    });
  }, [tasks]);

  const columnTarget = useDropTarget(
    dayTargetId(iso, 'cols'),
    (payload) => onDropTask(taskIdsFromDrag(payload), iso, null),
    droppable && !reorderable
  );

  const dropIntoSlot = (payload: DragPayload, beforeId: string | null) => {
    const moving = new Set(taskIdsFromDrag(payload));
    if (!beforeId) {
      onDropTask([...moving], iso, null);
      return;
    }
    const index = tasks.findIndex((task) => task.id === beforeId);
    const normalizedBeforeId =
      index !== -1 && !moving.has(beforeId)
        ? beforeId
        : tasks.slice(Math.max(0, index + 1)).find((task) => !moving.has(task.id))?.id ?? null;
    onDropTask([...moving], iso, normalizedBeforeId);
  };

  const rememberChipLayout = React.useCallback((taskId: string, event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setChipLayouts((prev) => {
      const current = prev[taskId];
      if (current && Math.abs(current.y - y) < 0.5 && Math.abs(current.height - height) < 0.5) return prev;
      return { ...prev, [taskId]: { y, height } };
    });
  }, []);
  const insertStops = React.useMemo(
    () => buildInsertStops(iso, tasks, chipLayouts, draggingCompleted),
    [iso, tasks, chipLayouts, draggingCompleted]
  );

  return (
    <View
      ref={!reorderable ? columnTarget.ref : undefined}
      onLayout={!reorderable ? columnTarget.onLayout : undefined}
      collapsable={false}
      style={[
        styles.col,
        isDropDay && {
          backgroundColor: colors.accentTintBg,
          borderColor: accent,
        },
      ]}
    >
      <Pressable style={styles.colHeader} onPress={() => onSelectDate(date)}>
        <Text style={styles.colWeekday}>{weekdayShort(date).toUpperCase()}</Text>
        <View
          style={[
            styles.colDayBadge,
            isToday && { backgroundColor: accent },
            isSelected && { backgroundColor: selectedBg },
          ]}
        >
          <Text style={[styles.colDay, isToday && { color: '#fff', fontFamily: fonts.sansSemiBold }]}>
            {date.getDate()}
          </Text>
        </View>
      </Pressable>

      <ScrollView
        style={styles.colScroll}
        contentContainerStyle={[styles.colBody, !!bottomClearance && { paddingBottom: bottomClearance }]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}
      >
        <View style={styles.chipsLayer}>
          {tasks.map((task) => (
            <TaskChip
              key={task.id}
              task={task}
              listColor={task.listId ? listColors.get(task.listId) : undefined}
              onLayout={(event) => rememberChipLayout(task.id, event)}
              onPress={() => onOpenTask(task.id)}
            />
          ))}
          {droppable &&
            reorderable &&
            insertStops.map((stop, index) => {
              const bounds = insertBounds(insertStops, index);
              return (
                <InsertBoundary
                  key={stop.id}
                  id={stop.id}
                  top={bounds.top}
                  height={bounds.height}
                  bottom={bounds.bottom}
                  lineTop={stop.lineTop - bounds.top}
                  onDrop={(payload) => dropIntoSlot(payload, stop.beforeId)}
                />
              );
            })}
        </View>
      </ScrollView>
    </View>
  );
});

interface ChipLayout {
  y: number;
  height: number;
}

interface InsertStop {
  id: string;
  beforeId: string | null;
  lineTop: number;
}

function lineBefore(layout: ChipLayout): number {
  return Math.max(0, layout.y - INSERT_GAP / 2 - INSERT_LINE_HEIGHT / 2);
}

function lineAfter(layout: ChipLayout): number {
  return layout.y + layout.height + INSERT_GAP / 2 - INSERT_LINE_HEIGHT / 2;
}

function buildInsertStops(
  iso: string,
  tasks: Task[],
  layouts: Record<string, ChipLayout>,
  draggingCompleted: boolean
): InsertStop[] {
  const bucketTasks = tasks.filter((task) => task.completed === draggingCompleted);
  const stops = bucketTasks.flatMap((task): InsertStop[] => {
    const layout = layouts[task.id];
    return layout
      ? [{ id: `cols/day:${iso}/before:${task.id}`, beforeId: task.id, lineTop: lineBefore(layout) }]
      : [];
  });
  const firstCompleted = tasks.find((task) => task.completed);
  const lastInBucket = bucketTasks[bucketTasks.length - 1];
  const lastTask = tasks[tasks.length - 1];
  const terminalLayout = draggingCompleted
    ? layouts[lastInBucket?.id ?? lastTask?.id ?? '']
    : firstCompleted
      ? layouts[firstCompleted.id]
      : layouts[lastInBucket?.id ?? ''];

  if (tasks.length === 0) {
    stops.push({ id: `cols/day:${iso}/append`, beforeId: null, lineTop: INSERT_GAP / 2 - INSERT_LINE_HEIGHT / 2 });
  } else if (draggingCompleted) {
    if (terminalLayout) {
      stops.push({ id: `cols/day:${iso}/append`, beforeId: null, lineTop: lineAfter(terminalLayout) });
    }
  } else if (firstCompleted) {
    if (terminalLayout) {
      stops.push({
        id: `cols/day:${iso}/append-active`,
        beforeId: firstCompleted.id,
        lineTop: lineBefore(terminalLayout),
      });
    }
  } else if (terminalLayout) {
    stops.push({ id: `cols/day:${iso}/append`, beforeId: null, lineTop: lineAfter(terminalLayout) });
  }

  return stops.sort((a, b) => a.lineTop - b.lineTop);
}

function insertBounds(stops: InsertStop[], index: number): { top: number; height?: number; bottom?: number } {
  const center = stops[index].lineTop + INSERT_LINE_HEIGHT / 2;
  const prev = stops[index - 1]?.lineTop;
  const next = stops[index + 1]?.lineTop;
  const top = prev === undefined ? 0 : (prev + INSERT_LINE_HEIGHT / 2 + center) / 2;
  if (next === undefined) return { top, bottom: 0 };
  const bottom = (center + next + INSERT_LINE_HEIGHT / 2) / 2;
  return { top, height: Math.max(1, bottom - top) };
}

/** Draggable so a task can be moved between days without leaving the week. */
function TaskChip({
  task,
  listColor,
  onLayout,
  onPress,
}: {
  task: Task;
  listColor?: string;
  onLayout: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  const { onLongPress, ...handlers } = useDraggable({ taskId: task.id, title: task.title });
  const isSource = useDragSource(task.id);

  return (
    <View
      onLayout={onLayout}
      collapsable={false}
      style={styles.chipWrap}
      {...handlers}
    >
      <Pressable
        style={[
          styles.chip,
          !!listColor && styles.chipWithRail,
          task.completed && styles.chipCompleted,
          isSource && { backgroundColor: colors.accentTintBg, borderColor: accent },
        ]}
        onPress={onPress}
        onLongPress={onLongPress}
      >
        {!!listColor && <View pointerEvents="none" style={[styles.chipListRail, { backgroundColor: listColor }]} />}
        <View style={[styles.chipDot, { backgroundColor: priorityColor(task.priority, colors) }]} />
        <View style={styles.chipText}>
          <Text style={[styles.chipTitle, task.completed && styles.chipDone]} numberOfLines={2}>
            {task.title}
          </Text>
          {!!task.dueTime && <Text style={styles.chipTime}>{formatTime24to12(task.dueTime)}</Text>}
        </View>
      </Pressable>
    </View>
  );
}

function InsertBoundary({
  id,
  top,
  height,
  bottom,
  lineTop,
  onDrop,
}: {
  id: string;
  top: number;
  height?: number;
  bottom?: number;
  lineTop: number;
  onDrop: (payload: DragPayload) => void;
}) {
  const styles = useStyles();
  const accent = useAccent();
  const { ref, onLayout, isOver } = useDropTarget(id, onDrop, true);

  return (
    <View
      ref={ref}
      onLayout={onLayout}
      pointerEvents="none"
      collapsable={false}
      style={[styles.insertBoundary, height === undefined ? { top, bottom: bottom ?? 0 } : { top, height }]}
    >
      {isOver && (
        <View
          pointerEvents="none"
          style={[styles.insertLine, { top: Math.max(0, lineTop), backgroundColor: accent }]}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  week: {
    flex: 1,
    paddingBottom: 12,
    // Holds the days past the edge inside the grid, clear of a pane beside it.
    overflow: 'hidden',
  },
  track: {
    flex: 1,
    flexDirection: 'row',
    gap: COLUMN_GAP,
    paddingHorizontal: EDGE_PADDING,
  },
  /** A column in the plain row, taking its share of the width. */
  shared: {
    flex: 1,
    minWidth: 0,
  },
  /** A column on the swipeable track. Its slot is laid out, so it is right from the first frame. */
  placed: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  col: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    backgroundColor: c.surface,
    overflow: 'hidden',
  },
  colHeader: {
    alignItems: 'center',
    paddingVertical: 6,
    gap: 2,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  colWeekday: {
    fontFamily: fonts.monoRegular,
    fontSize: 9.5,
    letterSpacing: 0.5,
    color: c.textTertiary,
  },
  colDayBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  colDay: {
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    color: c.textPrimary,
  },
  /**
   * Without this the scroller takes its height from the chips in it, so on a
   * light day the column is mostly a plain View and a drag started in the empty
   * part of it — which is most of it — scrolls nothing.
   */
  colScroll: {
    flex: 1,
  },
  colBody: {
    padding: 4,
    // Fills the column even when the chips don't, so the whole of it is content
    // the finger can pull on rather than the top few rows of it.
    flexGrow: 1,
  },
  chipsLayer: {
    flexGrow: 1,
    position: 'relative',
    paddingBottom: INSERT_GAP,
  },
  chipWrap: {
    position: 'relative',
    marginTop: INSERT_GAP,
    // Spread as a plain object rather than suppressed line by line: a
    // `@ts-expect-error` inside the builder stops `makeStyles` inferring the
    // sheet's shape at all, and every style name goes missing.
    ...({ userSelect: 'none', cursor: 'grab' } as object),
  },
  insertBoundary: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 3,
  },
  insertLine: {
    position: 'absolute',
    left: 4,
    right: 4,
    height: INSERT_LINE_HEIGHT,
    borderRadius: INSERT_LINE_HEIGHT / 2,
  },
  chip: {
    position: 'relative',
    flexDirection: 'row',
    gap: 6,
    padding: 6,
    borderRadius: 6,
    backgroundColor: c.surfaceMuted,
    borderWidth: 1,
    borderColor: c.border,
  },
  chipListRail: {
    position: 'absolute',
    left: 3,
    top: 0,
    bottom: 0,
    width: 3,
  },
  /** Clears the rail (left 3 + width 3) so the priority dot doesn't sit on it. */
  chipWithRail: {
    paddingLeft: 12,
  },
  chipCompleted: {
    opacity: 0.55,
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 4,
  },
  chipText: {
    flex: 1,
    minWidth: 0,
  },
  chipTitle: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    lineHeight: 15,
    color: c.textPrimary,
  },
  chipDone: {
    textDecorationLine: 'line-through',
    color: c.textTertiary,
  },
  chipTime: {
    fontFamily: fonts.monoRegular,
    fontSize: 10,
    color: c.textTertiary,
    marginTop: 2,
  },
}));
