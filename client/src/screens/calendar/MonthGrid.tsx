import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { alpha, priorityColor } from '../../theme/colors';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { addDays, addMonths, buildMonthGrid, dayNumber, isSameDay, pageCalendar, startOfWeek, toISODate } from '../../data/dateUtils';
import { Task } from '../../data/types';
import Card from '../../components/Card';
import { dayTargetId } from '../../drag/hitTest';
import { taskIdsFromDrag } from '../../drag/DragContext';
import { useDropTarget } from '../../drag/useDropTarget';
import { FINE_POINTER } from '../../data/platform';
import { IconChevronDown } from '../../icons/Icons';

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** A 30px day badge in a cell padded 2px top and bottom. */
const CELL_HEIGHT = 34;
/**
 * A month spans five weeks or six. The grid reserves six either way, so the
 * card's height doesn't move as the pager slides from one month to the next —
 * and doesn't drag whatever is below it up and down on every swipe.
 */
const GRID_HEIGHT = CELL_HEIGHT * 6;
/** The finger's journey from six rows down to one. */
const COLLAPSE_TRAVEL = GRID_HEIGHT - CELL_HEIGHT;

/** Matched to the drawer's swipe, which is the other horizontal gesture here. */
const SWIPE_ACTIVATE_X = 20;
const SWIPE_FAIL_Y = 15;
const SWIPE_FLING = 350;
/** A quarter of the way across commits without needing a flick. */
const SWIPE_COMMIT = 0.25;
const COLLAPSE_ACTIVATE_Y = 12;
const COLLAPSE_FLING = 400;
/** A click on the handle this soon after a drag is the end of that drag, not a tap. */
const CLICK_AFTER_DRAG_MS = 100;
const PAGE_MS = 220;
const PAGE_EASING = Easing.out(Easing.cubic);

function priorityWeight(p: Task['priority']): number {
  return { high: 3, medium: 2, low: 1, none: 0 }[p];
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

interface Props {
  /**
   * What the grid is showing: the month containing this date when expanded, the
   * week containing it when collapsed. The calendar pages this on its own and
   * moves nothing else, so it drifts away from `selectedDate` freely — and since
   * one date answers both questions, changing height never has to move it.
   */
  anchor: Date;
  selectedDate: Date;
  today: Date;
  byDate: Map<string, Task[]>;
  onSelectDate: (date: Date) => void;
  onChangeAnchor: (date: Date) => void;
  /** Plan view only: makes every day cell a drop target for scheduling. */
  onDropTask?: (taskIds: string[], iso: string) => void;
  /** Shades the span the day-column views are showing, so the grid doubles as a locator. */
  rangeStart?: Date;
  rangeEnd?: Date;
  /**
   * The day the span starts on right now, as a day number with a fraction while the
   * columns are being swiped. The shading is drawn from this, so it slides with them.
   */
  leadDay?: SharedValue<number>;
  /** Open on one week rather than the whole month. Restored between sessions. */
  weekView?: boolean;
  onWeekViewChange?: (weekView: boolean) => void;
}

/**
 * The month, swipeable sideways to change month and draggable upwards to shrink
 * to the anchor's week — which hands the height back to whatever the screen puts
 * below the calendar. The handle along the bottom says so, and a tap on it does
 * the same. The whole card takes the drag, so the handle is never a small target.
 *
 * Three pages sit side by side on a track so the one being swiped towards moves
 * with the finger rather than appearing when it lifts. A page is a month, or a
 * single week once collapsed: sideways then steps a week at a time, and takes
 * the selected day with it so the list below follows.
 *
 * Pages are placed by an absolute page number that only ever counts up or down,
 * never by their position in the rendered window. That is what makes committing
 * a page free: the slide leaves the track on page n+1 and stays there, and when
 * React catches up the window becomes {n, n+1, n+2} — the two pages that were
 * already on screen keep the coordinates they had, one off-screen page unmounts
 * and another mounts. Nothing moves, so there is nothing to catch mid-move.
 *
 * Recentring the track after each commit is the obvious alternative and it is
 * the one that flickers: the reset is a write to the UI thread while the new
 * pages arrive through the renderer, and on the frames where the renderer wins
 * you see the page past the one you asked for.
 *
 * A month changed from outside — the arrows, Today, collapsing to a week — moves
 * no page either. The window is derived from the anchor, so the same coordinates
 * simply hold different dates.
 *
 * Collapsing keeps the month drawn until the shrink has finished, because a
 * month clipped to the selected week's row is the same thing as that week.
 * Opening runs it backwards: the month is put back the moment the finger starts
 * pulling down, while there is still only one row showing to see it in.
 */
export default function MonthGrid({
  anchor,
  selectedDate,
  today,
  byDate,
  onSelectDate,
  onChangeAnchor,
  onDropTask,
  rangeStart,
  rangeEnd,
  leadDay,
  weekView = false,
  onWeekViewChange,
}: Props) {
  const styles = useStyles();
  const colors = useColors();
  /** A page's width in pixels, which is what places them. Zero until first layout. */
  const [width, setWidth] = useState(0);
  /**
   * Which page the track is parked on, counting from wherever it started. It has
   * no meaning beyond spacing the pages out — only that it moves by exactly the
   * one page the slide moved by.
   */
  const [page, setPage] = useState(0);

  const pageWidth = useSharedValue(0);
  const scrollX = useSharedValue(0);
  /** Where the track was when the current sideways drag took hold. */
  const grabbedX = useSharedValue(0);
  /** 1 is the whole month, 0 is the single week. */
  const expand = useSharedValue(weekView ? 0 : 1);
  /** Where `expand` was when the current vertical drag took hold. */
  const grabbed = useSharedValue(0);
  /** Cleared once a committed page has landed, so a second swipe can't outrun it. */
  const paging = useSharedValue(false);
  const swiping = useSharedValue(false);
  /** When the last drag let go. The browser follows one with a click of its own. */
  const releasedAt = useSharedValue(0);

  /**
   * Whether the pages are weeks. Follows the prop, but leads it while opening:
   * the month has to be on screen before it can be grown into.
   */
  const [weeks, setWeeks] = useState(weekView);
  /**
   * A change from outside — the desktop's month button — animates the same
   * height the drag does. One the drag made has already landed there, so it
   * finds nothing to do. Closing keeps the month's pages until the height is
   * down, as the drag does.
   */
  useEffect(() => {
    if (!weekView) setWeeks(false);
    const target = weekView ? 0 : 1;
    if (expand.value === target) {
      setWeeks(weekView);
      return;
    }
    expand.value = withTiming(target, { duration: PAGE_MS, easing: PAGE_EASING }, (done) => {
      if (done && target === 0) scheduleOnRN(setWeeks, true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekView]);

  /** The anchor read as whichever unit the pages are. */
  const pageAnchor = useMemo(
    () => (weeks ? startOfWeek(anchor) : startOfMonth(anchor)),
    [weeks, anchor]
  );

  const pages = useMemo(
    () =>
      weeks
        ? [addDays(pageAnchor, -7), pageAnchor, addDays(pageAnchor, 7)]
        : [addMonths(pageAnchor, -1), pageAnchor, addMonths(pageAnchor, 1)],
    [weeks, pageAnchor]
  );

  /**
   * Which row of the month is the single visible one: the row a collapse closes
   * onto, and the row an open grows back out of. Both are the anchor's week, so
   * the height gesture is reversible — collapse, open, collapse again and the
   * same week comes back rather than the selection's.
   */
  const visibleRow = useMemo(() => {
    if (weeks) return 0;
    const week = startOfWeek(anchor);
    const at = buildMonthGrid(pageAnchor).findIndex(({ date }) => isSameDay(date, week));
    return at < 0 ? 0 : Math.floor(at / 7);
  }, [weeks, pageAnchor, anchor]);

  // Only when the page width itself changes, which means a rotation or a resize.
  // `page` is deliberately not a dependency: the swipe path keeps the track and
  // the page number in step by moving both by exactly one page, and writing the
  // track's position from here on every commit is the flicker this design exists
  // to avoid.
  useLayoutEffect(() => {
    pageWidth.value = width;
    scrollX.value = -page * width;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  // The commit has landed, so a fresh swipe can be taken.
  useLayoutEffect(() => {
    paging.value = false;
  }, [page, paging]);

  // Paging moves the calendar and nothing else. The selection and the day views
  // below stay where they are, which is what lets a week or a month that isn't
  // the one you are working in be scrolled into reach as a drop target.
  const commitPage = useCallback(
    (delta: number) => {
      setPage((n) => n + delta);
      onChangeAnchor(pageCalendar(pageAnchor, delta, weeks ? 'week' : 'month', [selectedDate, today]));
    },
    [weeks, pageAnchor, selectedDate, today, onChangeAnchor]
  );

  // Only the height changes hands. The anchor already names the week the strip
  // closes onto and the month it opens into, so neither direction has to move it.
  const settleHeight = useCallback(
    (open: boolean) => {
      setWeeks(!open);
      if (weekView === open) onWeekViewChange?.(!open);
    },
    [weekView, onWeekViewChange]
  );

  /** The month has to exist before the drag can open it; clipped, it looks the same. */
  const beginOpening = useCallback(() => setWeeks(false), []);

  const swipe = Gesture.Pan()
    // Horizontal travel only, and enough of it that a tap on a day, or a scroll
    // of the screen this sits on, is never read as a page.
    .activeOffsetX([-SWIPE_ACTIVATE_X, SWIPE_ACTIVATE_X])
    .failOffsetY([-SWIPE_FAIL_Y, SWIPE_FAIL_Y])
    .onBegin(() => {
      swiping.value = !paging.value;
      grabbedX.value = scrollX.value;
    })
    .onUpdate((e) => {
      if (swiping.value) scrollX.value = grabbedX.value + e.translationX;
    })
    .onEnd((e) => {
      releasedAt.value = Date.now();
      if (!swiping.value) return;
      const w = pageWidth.value;
      // No layout yet, so there is no page width to commit against.
      if (w <= 0) {
        scrollX.value = grabbedX.value;
        return;
      }
      const far = Math.abs(e.translationX) > w * SWIPE_COMMIT;
      const flung = Math.abs(e.velocityX) > SWIPE_FLING;
      // Dragging left pulls the following page in from the right, and back again.
      const delta = far || flung ? Math.sign(-e.translationX) : 0;
      if (delta !== 0) paging.value = true;
      // Settles on the page's own coordinate and is left there. See the note on
      // the component: nothing puts the track back afterwards.
      scrollX.value = withTiming(
        grabbedX.value - delta * w,
        { duration: PAGE_MS, easing: PAGE_EASING },
        (done) => {
          if (done && delta !== 0) scheduleOnRN(commitPage, delta);
        }
      );
    });

  const collapse = Gesture.Pan()
    .activeOffsetY([-COLLAPSE_ACTIVATE_Y, COLLAPSE_ACTIVATE_Y])
    .failOffsetX([-SWIPE_ACTIVATE_X, SWIPE_ACTIVATE_X])
    .onStart((e) => {
      grabbed.value = expand.value;
      if (expand.value < 1 && e.translationY > 0) scheduleOnRN(beginOpening);
    })
    .onUpdate((e) => {
      expand.value = Math.min(1, Math.max(0, grabbed.value + e.translationY / COLLAPSE_TRAVEL));
    })
    .onEnd((e) => {
      releasedAt.value = Date.now();
      // A flick decides on its own; a slow drag goes wherever it is nearer.
      const open =
        e.velocityY > COLLAPSE_FLING
          ? true
          : e.velocityY < -COLLAPSE_FLING
            ? false
            : expand.value > 0.5;
      expand.value = withTiming(open ? 1 : 0, { duration: PAGE_MS, easing: PAGE_EASING }, (done) => {
        if (done) scheduleOnRN(settleHeight, open);
      });
    });

  // Both read the same touch and neither can be half right, so whichever passes
  // its thresholds first takes it outright.
  const gesture = Gesture.Race(swipe, collapse);

  const viewport = useAnimatedStyle(() => ({
    height: CELL_HEIGHT + COLLAPSE_TRAVEL * expand.value,
  }));

  // The vertical step is what holds one week in the single visible row while the
  // rest of the month closes over it, or opens back out around it.
  const rowOffset = visibleRow * CELL_HEIGHT;
  const track = useAnimatedStyle(() => ({
    transform: [{ translateX: scrollX.value }, { translateY: -rowOffset * (1 - expand.value) }],
  }));

  return (
    <Card>
      <GestureDetector gesture={gesture}>
        <View style={styles.gridCard} collapsable={false}>
          <View style={styles.weekdayRow}>
            {WEEKDAY_LETTERS.map((l, i) => (
              <Text key={i} style={styles.weekdayLetter}>
                {l}
              </Text>
            ))}
          </View>
          <Animated.View
            style={[styles.viewport, viewport]}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          >
            <Animated.View style={[styles.track, track]}>
              {pages.map((start, i) => {
                // Only the page on screen registers drop targets. Neighbouring pages
                // overlap at the edges — the 1st of a month appears in two month
                // grids — and ids are registry keys, so all three registering would
                // leave a day owned by a page that is off screen.
                const body = (
                  <CalendarPage
                    start={start}
                    weeks={weeks}
                    selectedDate={selectedDate}
                    today={today}
                    byDate={byDate}
                    onSelectDate={onSelectDate}
                    onChangeAnchor={onChangeAnchor}
                    onDropTask={i === 1 ? onDropTask : undefined}
                    rangeStart={rangeStart}
                    rangeEnd={rangeEnd}
                    leadDay={leadDay}
                    pageWidth={pageWidth}
                  />
                );
                // Nothing has been measured yet, so there is nowhere to put the
                // neighbours. The one being looked at fills the viewport, which is
                // where absolute placement puts it on the next frame anyway.
                if (width === 0) {
                  return i === 1 ? (
                    <View key={toISODate(start)} style={styles.solePage}>
                      {body}
                    </View>
                  ) : null;
                }
                return (
                  <View
                    key={toISODate(start)}
                    style={[styles.page, { left: (page + i - 1) * width, width }]}
                  >
                    {body}
                  </View>
                );
              })}
            </Animated.View>
          </Animated.View>
          {onWeekViewChange && (
            <Pressable
              onPress={() => {
                if (Date.now() - releasedAt.value > CLICK_AFTER_DRAG_MS) onWeekViewChange(!weekView);
              }}
              style={styles.handle}
              accessibilityRole="button"
              accessibilityLabel={weekView ? 'Show month' : 'Show week'}
            >
              {/* A pointer clicks where a thumb pulls, so it gets an arrow in place of the grabber. */}
              {FINE_POINTER ? (
                <View style={!weekView && styles.expandIconOpen}>
                  <IconChevronDown size={12} color={colors.textTertiary} />
                </View>
              ) : (
                <View style={styles.grabber} />
              )}
            </Pressable>
          )}
        </View>
      </GestureDetector>
    </Card>
  );
}

/**
 * One page of the pager: a whole month's cells, or a single week's.
 *
 * A week's days are never dimmed. The row spans two months as often as not, and
 * greying half of it would say the calendar had lost track of where it was.
 *
 * Memoised because the grid holds its page width in state: a window resize
 * re-renders the grid on every frame of the drag, and nothing a page draws
 * depends on that width — its frame comes from the wrapper the grid sizes.
 */
const CalendarPage = memo(function CalendarPage({
  start,
  weeks,
  selectedDate,
  today,
  byDate,
  onSelectDate,
  onChangeAnchor,
  onDropTask,
  rangeStart,
  rangeEnd,
  leadDay,
  pageWidth,
}: Omit<Props, 'anchor' | 'weekView' | 'onWeekViewChange'> & {
  start: Date;
  weeks: boolean;
  /** Shared rather than a number, so a resize moves the band without a render. */
  pageWidth: SharedValue<number>;
}) {
  const colors = useColors();
  const styles = useStyles();

  const cells = useMemo(
    () =>
      weeks
        ? Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), inMonth: true }))
        : buildMonthGrid(start),
    [weeks, start]
  );
  const rows = useMemo(() => {
    const out: typeof cells[] = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [cells]);

  // Compared as day numbers so a partial-day time never shifts the band.
  const rangeFrom = rangeStart ? dayNumber(rangeStart) : null;
  const rangeTo = rangeEnd ? dayNumber(rangeEnd) : null;
  const inRange = (date: Date) =>
    rangeFrom !== null && rangeTo !== null && dayNumber(date) >= rangeFrom && dayNumber(date) <= rangeTo;

  const dotColorFor = (iso: string): string | null => {
    const dayTasks = byDate.get(iso);
    if (!dayTasks || dayTasks.length === 0) return null;
    const top = dayTasks.reduce((best, t) => (priorityWeight(t.priority) > priorityWeight(best.priority) ? t : best));
    return top.priority === 'none' ? colors.textTertiary : priorityColor(top.priority, colors);
  };

  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={toISODate(row[0].date)} style={styles.gridRow}>
          {leadDay && rangeFrom !== null && rangeTo !== null && (
            <RangeBand
              rowDay={dayNumber(row[0].date)}
              dayCount={rangeTo - rangeFrom + 1}
              leadDay={leadDay}
              pageWidth={pageWidth}
            />
          )}
          {row.map(({ date, inMonth }) => (
            <DayCell
              key={toISODate(date)}
              date={date}
              inMonth={inMonth}
              today={today}
              selectedDate={selectedDate}
              dot={dotColorFor(toISODate(date))}
              onSelectDate={onSelectDate}
              onChangeAnchor={onChangeAnchor}
              onDropTask={onDropTask}
              inRange={inRange(date)}
            />
          ))}
        </View>
      ))}
    </View>
  );
});

/**
 * The shaded span as one week's row shows it. Every row draws the whole span and
 * clips it, so one reaching across a weekend leaves one row as it enters the next,
 * with its rounded ends only where it really starts and stops.
 */
function RangeBand({
  rowDay,
  dayCount,
  leadDay,
  pageWidth,
}: {
  /** The day number of the row's Sunday. */
  rowDay: number;
  dayCount: number;
  leadDay: SharedValue<number>;
  pageWidth: SharedValue<number>;
}) {
  const styles = useStyles();
  const accent = useAccent();
  const sliding = useAnimatedStyle(() => {
    const offset = leadDay.value - rowDay;
    const shown = pageWidth.value > 0 && offset > -dayCount && offset < 7;
    // Rows it is nowhere near get an unchanging style, and so no updates.
    return { opacity: shown ? 1 : 0, transform: [{ translateX: shown ? (offset * pageWidth.value) / 7 : 0 }] };
  }, [rowDay, dayCount]);
  return (
    <Animated.View
      testID="range-band"
      pointerEvents="none"
      style={[styles.band, { width: `${(dayCount / 7) * 100}%`, backgroundColor: alpha(accent, 0.16) }, sliding]}
    />
  );
}

interface CellProps {
  date: Date;
  inMonth: boolean;
  today: Date;
  selectedDate: Date;
  dot: string | null;
  onSelectDate: (d: Date) => void;
  onChangeAnchor: (d: Date) => void;
  onDropTask?: (taskIds: string[], iso: string) => void;
  /** Already shaded by the band, so the selection adds nothing. */
  inRange: boolean;
}

function DayCell({
  date,
  inMonth,
  today,
  selectedDate,
  dot,
  onSelectDate,
  onChangeAnchor,
  onDropTask,
  inRange,
}: CellProps) {
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  const selectedBg = alpha(accent, 0.16);
  const iso = toISODate(date);
  const isToday = isSameDay(date, today);
  const isSelected = isSameDay(date, selectedDate) && !isToday && !inRange;

  const { ref, onLayout, isOver } = useDropTarget(
    dayTargetId(iso, 'month'),
    (payload) => onDropTask?.(taskIdsFromDrag(payload), iso),
    !!onDropTask
  );

  return (
    <View
      style={styles.cell}
      // Only measured and registered when the grid is droppable.
      ref={onDropTask ? ref : undefined}
      onLayout={onDropTask ? onLayout : undefined}
      collapsable={false}
    >
      <Pressable
        onPress={() => {
          onSelectDate(date);
          if (!inMonth) onChangeAnchor(date);
        }}
      >
        <View
          style={[
            styles.cellInner,
            isToday && { backgroundColor: accent },
            isSelected && { backgroundColor: selectedBg },
            !!onDropTask && isOver && { borderWidth: 2, borderColor: accent, backgroundColor: colors.accentTintBg },
          ]}
        >
          <Text
            style={[
              styles.cellText,
              !inMonth && { color: colors.textFaint },
              isToday && { color: '#fff', fontFamily: fonts.sansSemiBold },
            ]}
          >
            {date.getDate()}
          </Text>
          {dot && !isToday && <View style={[styles.dot, { backgroundColor: dot }]} />}
        </View>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  gridCard: {
    padding: 8,
    paddingBottom: 0,
  },
  /** The width of the card, so the pull can start anywhere along its bottom edge. */
  handle: {
    height: FINE_POINTER ? 18 : 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.textFaint,
  },
  expandIconOpen: {
    transform: [{ rotate: '180deg' }],
  },
  weekdayRow: {
    flexDirection: 'row',
  },
  weekdayLetter: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.monoRegular,
    fontSize: 10,
    color: c.textTertiary,
  },
  /** Clips the pages either side, and the weeks above and below. */
  viewport: {
    overflow: 'hidden',
  },
  track: {
    flex: 1,
  },
  /** Placed by page number, so a commit never has to move one. */
  page: {
    position: 'absolute',
    top: 0,
    height: GRID_HEIGHT,
  },
  solePage: {
    width: '100%',
    height: GRID_HEIGHT,
  },
  grid: {
    flex: 1,
  },
  gridRow: {
    flexDirection: 'row',
    overflow: 'hidden',
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 2,
  },
  band: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 8,
  },
  cellInner: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellText: {
    fontFamily: fonts.sansRegular,
    fontSize: 14,
    color: c.textPrimary,
  },
  dot: {
    position: 'absolute',
    bottom: 2,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
}));
