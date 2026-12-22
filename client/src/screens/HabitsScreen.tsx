import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import Pressable from '../components/HoverPressable';
import Card from '../components/Card';
import Divider from '../components/Divider';
import GlassIconButton from '../components/GlassIconButton';
import Sheet from '../components/Sheet';
import HabitCheckButton from '../components/habits/HabitCheckButton';
import CraneGallery from '../components/habits/CraneGallery';
import { CraneWeek } from '../components/habits/CraneWeek';
import DayRing, { RingSegment } from '../components/habits/DayRing';
import YearGlance from '../components/habits/YearGlance';
import { yearLabelWeeks } from '../components/habits/yearScale';
import HabitDetail from '../components/habits/HabitDetail';
import HabitEditor, { HabitEditorTarget } from '../components/habits/HabitEditor';
import { useHabitChime } from '../components/habits/useHabitChime';
import { useAccent, useColors, useTextScale } from '../theme/ThemeContext';
import { useFontScale } from '../theme/textScale';
import { useHoverBg } from '../theme/hover';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useScreenWidthSelector, useSidebar } from '../navigation/SidebarContext';
import { useHideDetailWhileFocused } from '../navigation/DetailContext';
import { NATIVE_TAB_CONTENT_PADDING } from '../navigation/nativeTabBarLayout';
import { FINE_POINTER, FLOATING_TAB_BAR } from '../data/platform';
import { useTasks } from '../data/TaskContext';
import { Habit } from '../data/types';
import { fromISODate, toISODate } from '../data/dateUtils';
import { hapticAction, hapticCelebrate } from '../data/haptics';
import Svg, { Path } from 'react-native-svg';
import { IconChevronDown, IconChevronRight, IconMenu, IconPlus, IconPlusBig } from '../icons/Icons';
import {
  CheckInIndex,
  HabitDayState,
  countOn,
  daySummary,
  doneOn,
  habitDayState,
  habitStreak,
  indexCheckIns,
  nextDue,
  periodProgress,
  scheduleLabel,
  shiftDate,
  streakLabel,
  streakPhrase,
} from '@yarukoto/domain/habits';

const LONG_DATE = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const SHORT_DATE = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const DOW = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
/** Width of the habit pane beside the grid, on the desktop. */
const PANE_WIDTH = 340;
/**
 * The narrowest the grid's side gets with the pane open beside it. Below this
 * the pane would squeeze the week to a day or two, so a habit opens as a
 * dialog instead.
 */
const GRID_MIN_WIDTH = 520;
/** How long the check-off note stays. */
const TOAST_MS = 2200;
const TOAST_DELAY = 420;

/** The wall-clock day, kept fresh across midnight and a return to the app. */
function useToday(): string {
  const [today, setToday] = useState(() => toISODate(new Date()));
  useEffect(() => {
    const check = () => setToday(toISODate(new Date()));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    const timer = setInterval(check, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);
  return today;
}

/**
 * Habits: the day's ring, each habit's week, and the past year at a glance.
 *
 * On the desktop the week is a grid you click through, with the chosen habit
 * open beside it. On a phone the day comes first — what is due, what can still
 * count this week, what is done — and a habit opens as a sheet.
 */
export default function HabitsScreen() {
  const styles = useStyles();
  const colors = useColors();
  const accent = useAccent();
  const insets = useSafeAreaInsets();
  const hoverBg = useHoverBg();
  const { wide, openDrawer } = useSidebar();
  const { state, supportsFeature, setCheckIn } = useTasks();
  const chime = useHabitChime();
  const today = useToday();
  const [editor, setEditor] = useState<HabitEditorTarget | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const paneFits = useScreenWidthSelector((width) => width - PANE_WIDTH >= GRID_MIN_WIDTH);
  const paneBeside = wide && paneFits;
  // The tab stays mounted behind others, and a resize there can still move the
  // habit from the pane to a dialog: a dialog shows only with Habits in front,
  // and the selection waits for the return.
  const focused = useIsFocused();
  // The smallest desktop windows can't hold even a few days beside a name and a
  // streak, so they get the phone's day list instead of a clipped grid.
  const gridFits = useScreenWidthSelector((width) => width - SCREEN_PAD * 2 >= GRID_TIGHT_MIN);
  // How far apart the year's month names sit, read from the window rather than
  // measured, and re-rendering only when the spacing steps.
  const wideYear = wide && gridFits;
  // The desktop's own text size, or the phone's.
  const textSize = useTextScale() * useFontScale();
  const labelWeeks = useScreenWidthSelector((width) =>
    yearLabelWeeks(width - (paneBeside ? PANE_WIDTH : 0) - SCREEN_PAD * 2 - YEAR_CARD_PAD * 2, wideYear, textSize)
  );
  const [toast, setToast] = useState<{ key: number; text: string; color: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Nothing here is a task, so a task left open in a list stays out of the way.
  useHideDetailWhileFocused();

  const available = state.mode !== 'server' || supportsFeature('habits');
  const all = useMemo(
    () => state.habits.filter((h) => !h.deletedAt).sort((a, b) => a.order - b.order),
    [state.habits]
  );
  const habits = useMemo(() => all.filter((h) => !h.archivedAt), [all]);
  const archived = useMemo(() => all.filter((h) => h.archivedAt), [all]);
  const index = useMemo(() => indexCheckIns(state.habitCheckIns), [state.habitCheckIns]);
  const summary = useMemo(() => daySummary(index, habits, today), [index, habits, today]);
  const selected = all.find((h) => h.id === selectedId) ?? null;

  const segments = useMemo<RingSegment[]>(
    () =>
      summary.asked.map((h) => ({
        id: h.id,
        color: h.color,
        progress: Math.min(1, countOn(index, h.id, today) / Math.max(1, h.perDay)),
      })),
    [summary, index, today]
  );

  // Only a local check-in can request the reveal. Opening Habits, a pull,
  // or a change to the schedule can fill the ring without interrupting anyone.
  const [gallery, setGallery] = useState<'collection' | 'celebration' | null>(null);
  const [earned, setEarned] = useState<string | null>(null);
  const canCelebrate = focused && available && summary.perfect && !editor;
  useEffect(() => {
    if (!focused || !available || (gallery === 'celebration' && !summary.perfect)) setGallery(null);
    if (!earned) return;
    if (!canCelebrate || earned !== today || gallery) {
      setEarned(null);
      return;
    }
    const timer = setTimeout(() => {
      setEarned(null);
      setGallery('celebration');
      hapticCelebrate();
    }, TOAST_DELAY);
    return () => clearTimeout(timer);
  }, [focused, available, summary.perfect, canCelebrate, today, earned, gallery]);

  // The toast follows the check-off rather than landing on top of it: it waits
  // for the burst to play, then stays for TOAST_MS.
  const showToast = useCallback((text: string, color: string) => {
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast({ key: Date.now(), text, color });
      toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
    }, TOAST_DELAY);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const checkIn = useCallback(
    (habit: Habit, date: string, next: number) => {
      setCheckIn(habit.id, date, next);
      if (next >= habit.perDay) chime();
      if (date !== today || !next || habit.archivedAt) return;
      hapticAction();
      if (next < habit.perDay) return;
      const after = new Map(index);
      after.set(habit.id, new Map(index.get(habit.id)).set(date, next));
      if (!summary.perfect && daySummary(after, habits, today).perfect) {
        clearTimeout(toastTimer.current);
        setToast(null);
        if (!paneBeside) setSelectedId(null);
        setEarned(date);
      } else {
        showToast(`${habit.name} · ${streakPhrase(habitStreak(after, habit, today))}`, habit.color);
      }
    },
    [index, setCheckIn, chime, today, habits, summary.perfect, showToast, paneBeside]
  );

  const tap = (habit: Habit, date: string) => {
    const count = countOn(index, habit.id, date);
    checkIn(habit, date, count >= habit.perDay ? 0 : count + 1);
  };

  // Stable across renders, so rows that didn't change can skip rendering.
  const tapRef = useRef(tap);
  tapRef.current = tap;
  const onTap = useCallback((habit: Habit, date: string) => tapRef.current(habit, date), []);

  const header = (
    <View style={styles.header}>
      {!wide && (
        <GlassIconButton onPress={openDrawer} label="Menu" shortcut="toggleSidebar">
          <IconMenu />
        </GlassIconButton>
      )}
      <View style={styles.titleBlock}>
        <Text style={styles.title}>Habits</Text>
        {FINE_POINTER && <Text style={styles.date}>{LONG_DATE.format(fromISODate(today))}</Text>}
      </View>
      {available &&
        (FINE_POINTER ? (
          <Pressable onPress={() => setEditor({ kind: 'new' })} accessibilityRole="button" style={hoverBg(styles.newButton)}>
            <IconPlus size={13} color={colors.textPrimary} strokeWidth={2} />
            <Text style={styles.newButtonText}>New Habit</Text>
          </Pressable>
        ) : (
          <GlassIconButton onPress={() => setEditor({ kind: 'new' })} label="New Habit">
            <IconPlusBig />
          </GlassIconButton>
        ))}
    </View>
  );

  const hero = (
    <View style={[styles.hero, wide && styles.heroWide, !gridFits && styles.heroTight]}>
      <DayRing
        segments={segments}
        size={!gridFits && wide ? 96 : wide ? 132 : 120}
        date={today}
        done={summary.done}
      />
      <View style={styles.heroText}>
        <Text style={styles.heroKicker}>TODAY</Text>
        <Text style={styles.heroLine}>
          {!segments.length
            ? 'Nothing asked of you today.'
            : summary.perfect
              ? 'Perfect day'
              : `${summary.done} of ${segments.length} complete`}
        </Text>
        <Pressable
          onPress={() => setGallery('collection')}
          accessibilityRole="button"
          accessibilityLabel="View monthly crane collection"
          style={hoverBg(styles.collection)}
        >
          <CraneWeek habits={all} index={index} date={today} today={today} compact />
          <View style={styles.collectionLabel}>
            <Text style={[styles.weekCaption, { color: accent }]}>Crane collection</Text>
            <IconChevronRight color={accent} size={11} />
          </View>
        </Pressable>
      </View>
    </View>
  );

  const toastView = toast && (
    <Animated.View
      key={toast.key}
      entering={FadeInDown.duration(260)}
      exiting={FadeOut.duration(200)}
      pointerEvents="none"
      style={[styles.toast, wide ? { bottom: 24 } : { top: 8 }]}
    >
      <View style={[styles.toastDot, { backgroundColor: toast.color }]} />
      <Text style={styles.toastText}>{toast.text}</Text>
    </Animated.View>
  );

  const body = !available ? (
    <Text style={styles.empty}>
      This server can't keep habits yet. Update it, and the Habits tab works here without anything else to set up.
    </Text>
  ) : all.length === 0 ? (
    <View style={styles.emptyBlock}>
      <Text style={styles.emptyTitle}>Start a habit</Text>
      <Text style={styles.empty}>
        Something to do every day, a few times a week, or every few days.
      </Text>
      <Pressable onPress={() => setEditor({ kind: 'new' })} style={[styles.primary, { backgroundColor: accent }]}>
        <Text style={styles.primaryText}>New Habit</Text>
      </Pressable>
    </View>
  ) : wide && gridFits ? (
    <>
      {hero}
      <WeekGrid habits={habits} index={index} today={today} selectedId={selectedId} onSelect={setSelectedId} onTap={onTap} />
      <ArchivedList habits={archived} open={showArchived} onToggle={() => setShowArchived((v) => !v)} onSelect={setSelectedId} />
      <Card style={styles.yearCard}>
        <YearGlance habits={all} index={index} today={today} dayNames labelWeeks={labelWeeks} />
      </Card>
    </>
  ) : (
    <>
      {hero}
      <TodayList habits={habits} index={index} today={today} showLater={showLater} onToggleLater={() => setShowLater((v) => !v)} onTap={onTap} onOpen={setSelectedId} />
      <ArchivedList habits={archived} open={showArchived} onToggle={() => setShowArchived((v) => !v)} onSelect={setSelectedId} />
      <Card style={styles.yearCard}>
        <YearGlance habits={all} index={index} today={today} labelWeeks={labelWeeks} />
      </Card>
    </>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 6 }]}>
      <View style={styles.columns}>
        <View style={styles.main}>
          {header}
          <ScrollView
            contentContainerStyle={[styles.scroll, FLOATING_TAB_BAR && !wide && styles.scrollMobileTabs]}
          >
            {body}
          </ScrollView>
          {toastView}
        </View>
        {paneBeside && selected && (
          <ScrollView style={styles.pane} contentContainerStyle={styles.paneContent}>
            <HabitDetail
              key={selected.id}
              habit={selected}
              index={index}
              today={today}
              onCheckIn={checkIn}
              onEdit={() => setEditor({ kind: 'edit', habit: selected })}
              onDeleted={() => setSelectedId(null)}
            />
          </ScrollView>
        )}
      </View>
      {!paneBeside && (
        <Sheet visible={!!selected && focused && !gallery} onClose={() => setSelectedId(null)} title={selected?.name ?? 'Habit'} scroll maxHeight={720}>
          {selected && (
            <HabitDetail
              habit={selected}
              index={index}
              today={today}
              onCheckIn={checkIn}
              onEdit={() => {
                const h = selected;
                setSelectedId(null);
                setEditor({ kind: 'edit', habit: h });
              }}
              onDeleted={() => setSelectedId(null)}
            />
          )}
        </Sheet>
      )}
      {gallery && focused && available && (
        <CraneGallery
          habits={all}
          index={index}
          today={today}
          celebrate={gallery === 'celebration'}
          onClose={() => {
            // The detail pane may have become a modal while the reveal was open.
            if (!paneBeside && gallery === 'celebration') setSelectedId(null);
            setGallery(null);
          }}
        />
      )}
      <HabitEditor target={editor} onClose={() => setEditor(null)} onCreated={(id) => paneBeside && setSelectedId(id)} />
    </View>
  );
}

/** What sits to the right of a habit's name: its streak, or where its week or month stands. */
function standing(index: CheckInIndex, habit: Habit, today: string): { main: string; sub?: string; late?: boolean } {
  const streak = habitStreak(index, habit, today);
  const progress = periodProgress(index, habit, today);
  if (progress) {
    return {
      main: `${progress.done} / ${progress.target} this ${progress.period}`,
      sub: streak.current ? streakPhrase(streak) : undefined,
    };
  }
  const state = habitDayState(index, habit, today, today);
  const due = nextDue(index, habit, today);
  return {
    main: streak.current ? streakLabel(streak) : '—',
    sub:
      state === 'late'
        ? 'overdue'
        : state === 'due' && habit.schedule.kind === 'interval'
          ? 'due today'
          : due && due > today
            ? `due ${SHORT_DATE.format(fromISODate(due))}`
            : undefined,
    late: state === 'late',
  };
}

function WeekGrid({
  habits,
  index,
  today,
  selectedId,
  onSelect,
  onTap,
}: {
  habits: Habit[];
  index: CheckInIndex;
  today: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onTap: (habit: Habit, date: string) => void;
}) {
  const styles = useStyles();
  const accent = useAccent();
  // The pane beside the grid only ever opens where a whole week still fits.
  const week = useScreenWidthSelector((width) => width - SCREEN_PAD * 2 >= GRID_WEEK_MIN);
  const dayCount = week ? GRID_DAYS : GRID_DAYS_TIGHT;
  const band = `${accent}14`;
  const days = useMemo(
    () => Array.from({ length: dayCount }, (_, i) => shiftDate(today, i - (dayCount - 1))),
    [today, dayCount]
  );

  return (
    <Card>
      <View>
        <View style={[styles.gridRow, styles.gridHead]}>
          <View style={styles.gridName} />
          {days.map((d) => (
            <View key={d} style={[styles.gridCell, d === today && [styles.bandHead, { backgroundColor: band }]]}>
              <Text style={[styles.gridDow, d === today && { color: accent }]}>{DOW.format(fromISODate(d))}</Text>
              <Text style={[styles.gridDate, d === today && { color: accent }]}>{Number(d.slice(8))}</Text>
            </View>
          ))}
          <View style={styles.gridStreak}>
            <Text style={styles.gridStreakHead} numberOfLines={1}>
              STREAK
            </Text>
          </View>
        </View>
        {habits.map((habit, i) => {
          const cells = days.map((d) => ({ date: d, state: habitDayState(index, habit, d, today), count: countOn(index, habit.id, d) }));
          const s = standing(index, habit, today);
          return (
            <WeekRow
              key={habit.id}
              habit={habit}
              first={i === 0}
              last={i === habits.length - 1}
              band={band}
              today={today}
              selected={habit.id === selectedId}
              sig={`${cells.map((c) => `${c.state}${c.count}`).join(' ')}|${s.main}|${s.sub ?? ''}|${s.late ? 1 : 0}`}
              cells={cells}
              standing={s}
              onSelect={onSelect}
              onTap={onTap}
            />
          );
        })}
      </View>
    </Card>
  );
}

/**
 * The grid's columns. Each starts at its narrowest and grows into the row, the
 * days and the streak up to their widest and the name without limit. No width
 * comes from a column's content, so every row agrees, and none is worked out in
 * JavaScript, so a resize moves them all in the same frame as the window.
 *
 * Grown rather than shrunk: the Mac left shrinking columns at full width and
 * ran the streak off the card.
 */
const GRID_PAD_LEFT = 16;
const GRID_PAD_RIGHT = 14;
const GRID_NAME_MIN = 76;
/** As wide as today's button. */
const GRID_CELL_MIN = 30;
const GRID_CELL_MAX = 46;
const GRID_STREAK_MIN = 96;
const GRID_STREAK_MAX = 150;
const GRID_DAYS = 7;
/** The days kept, ending today, in a window too narrow for a whole week. */
const GRID_DAYS_TIGHT = 4;
/** The year card's padding. */
const YEAR_CARD_PAD = 16;
/** The screen's side padding, and the card's border with it. */
const SCREEN_PAD = 13;
/** The narrowest grid that holds a whole week. The full sidebar never leaves less. */
const GRID_WEEK_MIN = GRID_PAD_LEFT + GRID_PAD_RIGHT + GRID_NAME_MIN + GRID_DAYS * GRID_CELL_MIN + GRID_STREAK_MIN;
/** The narrowest grid at all, with only its tight run of days. */
const GRID_TIGHT_MIN =
  GRID_PAD_LEFT + GRID_PAD_RIGHT + GRID_NAME_MIN + GRID_DAYS_TIGHT * GRID_CELL_MIN + GRID_STREAK_MIN;

/**
 * One habit's week. A check-off changes one row, so each row renders only when
 * its own days, standing or selection change — the rest of the grid stays put
 * while the burst plays. `sig` is everything the row shows from the index.
 */
const WeekRow = React.memo(
  function WeekRow({
    habit,
    first,
    last,
    band,
    today,
    selected: on,
    cells,
    standing: s,
    onSelect,
    onTap,
  }: {
    habit: Habit;
    first: boolean;
    last: boolean;
    band: string;
    today: string;
    selected: boolean;
    sig: string;
    cells: { date: string; state: HabitDayState; count: number }[];
    standing: { main: string; sub?: string; late?: boolean };
    onSelect: (id: string) => void;
    onTap: (habit: Habit, date: string) => void;
  }) {
    const styles = useStyles();
    const colors = useColors();
    const hoverBg = useHoverBg();
    return (
      <View>
        {!first && <Divider />}
        <Pressable
          onPress={() => onSelect(habit.id)}
          accessibilityRole="button"
          accessibilityState={{ selected: on }}
          style={hoverBg([styles.gridRow, on && { backgroundColor: colors.selectedRowBg }], on)}
        >
          <View style={styles.gridName}>
            <Text style={styles.habitName} numberOfLines={1}>
              {habit.name}
            </Text>
            <Text style={styles.habitMeta} numberOfLines={1}>
              {scheduleLabel(habit)}
            </Text>
          </View>
          {cells.map(({ date: d, state, count }) => (
            <View
              key={d}
              style={[styles.gridCell, d === today && [styles.bandRow, last && styles.bandFoot, { backgroundColor: band }]]}
            >
              {d === today && TODAY_BUTTON.has(state) ? (
                <HabitCheckButton
                  color={habit.color}
                  count={count}
                  goal={habit.perDay}
                  late={state === 'late'}
                  size={30}
                  label={`${habit.name}, today`}
                  onPress={() => onTap(habit, d)}
                />
              ) : (
                <DayCell habit={habit} state={state} count={count} onPress={() => onTap(habit, d)} label={`${habit.name}, ${SHORT_DATE.format(fromISODate(d))}`} />
              )}
            </View>
          ))}
          <View style={styles.gridStreak}>
            <Text style={[styles.streakMain, s.late && { color: colors.priorityHigh }]} numberOfLines={1}>
              {s.main}
            </Text>
            {!!s.sub && (
              <Text style={[styles.streakSub, s.late && { color: colors.priorityHigh }]} numberOfLines={1}>
                {s.sub}
              </Text>
            )}
          </View>
        </Pressable>
      </View>
    );
  },
  (a, b) =>
    a.habit === b.habit &&
    a.first === b.first &&
    a.last === b.last &&
    a.band === b.band &&
    a.today === b.today &&
    a.selected === b.selected &&
    a.sig === b.sig &&
    a.onSelect === b.onSelect &&
    a.onTap === b.onTap
);

/** Today's states that get the full animated button; the rest read like any other day. */
const TODAY_BUTTON = new Set<HabitDayState>(['due', 'late', 'partial', 'done', 'open']);

/** A past day in the grid: quieter than today's button, but still one click to fix. */
function DayCell({
  habit,
  state,
  count,
  onPress,
  label,
}: {
  habit: Habit;
  state: HabitDayState;
  count: number;
  onPress: () => void;
  label: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  const disabled = state === 'none';
  const visual = (() => {
    switch (state) {
      case 'done':
        return (
          <View style={[styles.cellDisc, { backgroundColor: habit.color }]}>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <Path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </View>
        );
      case 'partial':
        return (
          <View style={[styles.cellDisc, { backgroundColor: `${habit.color}33` }]}>
            <Text style={[styles.cellCount, { color: habit.color }]}>{count}</Text>
          </View>
        );
      case 'missed':
        return <View style={[styles.cellDisc, styles.cellMissed]} />;
      case 'covered':
        return <View style={[styles.cellCovered, { backgroundColor: `${habit.color}38` }]} />;
      case 'open':
        return <View style={[styles.cellDisc, styles.cellOpen]} />;
      case 'off':
        return <View style={[styles.cellOff, { backgroundColor: colors.dividerStrong }]} />;
      default:
        return null;
    }
  })();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: state === 'done' }}
      accessibilityLabel={label}
      style={styles.cellTarget}
    >
      {visual}
    </Pressable>
  );
}

type Group = 'due' | 'anyWeek' | 'anyMonth' | 'done' | 'later';
/**
 * How long checked rows hold their places after the last tap before they move
 * to Done. Each tap starts it over, so a run of check-offs down the list stays
 * where the finger expects it until the run is over.
 */
const SETTLE_MS = 1500;

/** The phone's day: what is due, what can still count, what is done, and what can wait. */
function TodayList({
  habits,
  index,
  today,
  showLater,
  onToggleLater,
  onTap,
  onOpen,
}: {
  habits: Habit[];
  index: CheckInIndex;
  today: string;
  showLater: boolean;
  onToggleLater: () => void;
  onTap: (habit: Habit, date: string) => void;
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  // A row just tapped stays in its section until its check-off has played:
  // moving it at once would remount its button and cut the burst off. Rows
  // settle together once the taps stop, so none moves under the next tap.
  const [pinned, setPinned] = useState<ReadonlyMap<string, Group>>(new Map());
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const groups = useMemo(() => {
    const due: Habit[] = [];
    const anyWeek: Habit[] = [];
    const anyMonth: Habit[] = [];
    const done: Habit[] = [];
    const later: Habit[] = [];
    const lists: Record<Group, Habit[]> = { due, anyWeek, anyMonth, done, later };
    for (const h of habits) {
      const state = habitDayState(index, h, today, today);
      const pin = pinned.get(h.id);
      if (pin) lists[pin].push(h);
      else if (doneOn(index, h, today)) done.push(h);
      else if (h.schedule.kind === 'perPeriod') {
        // Open, or started today and not yet at its daily count: either way the
        // period still wants something from today.
        const active = state === 'open' || state === 'partial';
        (active ? (h.schedule.period === 'month' ? anyMonth : anyWeek) : later).push(h);
      }
      else if (state === 'due' || state === 'late' || state === 'partial') due.push(h);
      else later.push(h);
    }
    return lists;
  }, [habits, index, today, pinned]);

  const tapAndHold = useCallback(
    (habit: Habit, date: string) => {
      const group = (Object.keys(groups) as Group[]).find((g) => groups[g].some((h) => h.id === habit.id));
      if (group) setPinned((m) => new Map(m).set(habit.id, group));
      clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => setPinned(new Map()), SETTLE_MS);
      onTap(habit, date);
    },
    [groups, onTap]
  );

  const section = (title: string, list: Habit[]) =>
    list.length > 0 && (
      <View style={styles.section} key={title}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Card>
          {list.map((h, i) => (
            <Animated.View key={h.id} layout={LinearTransition.duration(240)}>
              {i > 0 && <Divider />}
              <TodayRow habit={h} index={index} today={today} onTap={tapAndHold} onOpen={onOpen} />
            </Animated.View>
          ))}
        </Card>
      </View>
    );

  return (
    <>
      {section('DUE TODAY', groups.due)}
      {section('THIS WEEK · ANY DAY', groups.anyWeek)}
      {section('THIS MONTH · ANY DAY', groups.anyMonth)}
      {section('DONE', groups.done)}
      {groups.later.length > 0 && (
        <View style={styles.section}>
          <Pressable onPress={onToggleLater} accessibilityRole="button" style={styles.foldRow}>
            <Text style={styles.sectionTitle}>NOT DUE TODAY · {groups.later.length}</Text>
            {showLater ? <IconChevronDown size={11} /> : <IconChevronRight size={11} />}
          </Pressable>
          {showLater && (
            <Card>
              {groups.later.map((h, i) => (
                <View key={h.id}>
                  {i > 0 && <Divider />}
                  <TodayRow habit={h} index={index} today={today} onTap={tapAndHold} onOpen={onOpen} />
                </View>
              ))}
            </Card>
          )}
        </View>
      )}
    </>
  );
}

function TodayRow({
  habit,
  index,
  today,
  onTap,
  onOpen,
}: {
  habit: Habit;
  index: CheckInIndex;
  today: string;
  onTap: (habit: Habit, date: string) => void;
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const hoverBg = useHoverBg();
  const s = standing(index, habit, today);
  const done = doneOn(index, habit, today);
  const strip = useMemo(
    () => Array.from({ length: 7 }, (_, i) => habitDayState(index, habit, shiftDate(today, i - 6), today)),
    [index, habit, today]
  );
  const progress = periodProgress(index, habit, today);
  const streak = habitStreak(index, habit, today);
  const meta = [progress ? s.main : streak.current ? streakPhrase(streak) : scheduleLabel(habit), s.sub]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable onPress={() => onOpen(habit.id)} style={hoverBg(styles.todayRow)} accessibilityRole="button">
      <View style={styles.todayText}>
        <Text style={[styles.habitName, done && { color: colors.textTertiary }]} numberOfLines={1}>
          {habit.name}
        </Text>
        <Text style={[styles.habitMeta, s.late && { color: colors.priorityHigh }]} numberOfLines={1}>
          {meta}
        </Text>
        <View style={styles.strip}>
          {progress
            ? Array.from({ length: progress.target }, (_, i) => (
                <View key={i} style={[styles.stripBar, i < progress.done && { backgroundColor: habit.color }]} />
              ))
            : strip.map((st, i) => (
                <View
                  key={i}
                  style={[
                    styles.stripBar,
                    st === 'done' && { backgroundColor: habit.color },
                    st === 'partial' && { backgroundColor: `${habit.color}66` },
                    st === 'covered' && { backgroundColor: `${habit.color}30` },
                    (st === 'off' || st === 'none') && { opacity: 0.35 },
                  ]}
                />
              ))}
        </View>
      </View>
      <HabitCheckButton
        color={habit.color}
        count={countOn(index, habit.id, today)}
        goal={habit.perDay}
        late={s.late}
        size={40}
        label={habit.name}
        onPress={() => onTap(habit, today)}
      />
    </Pressable>
  );
}

function ArchivedList({
  habits,
  open,
  onToggle,
  onSelect,
}: {
  habits: Habit[];
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  const styles = useStyles();
  const hoverBg = useHoverBg();
  if (habits.length === 0) return null;
  return (
    <View style={styles.section}>
      <Pressable onPress={onToggle} accessibilityRole="button" style={styles.foldRow}>
        <Text style={styles.sectionTitle}>ARCHIVED · {habits.length}</Text>
        {open ? <IconChevronDown size={11} /> : <IconChevronRight size={11} />}
      </Pressable>
      {open && (
        <Card>
          {habits.map((h, i) => (
            <View key={h.id}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => onSelect(h.id)} style={hoverBg(styles.archivedRow)}>
                <View style={[styles.archivedDot, { backgroundColor: h.color }]} />
                <Text style={styles.habitName}>{h.name}</Text>
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.screenBg },
  columns: { flex: 1, flexDirection: 'row' },
  main: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 10 },
  titleBlock: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  title: {
    fontFamily: FINE_POINTER ? fonts.sansSemiBold : fonts.sansBold,
    fontSize: FINE_POINTER ? 16 : 22,
    color: c.textPrimary,
  },
  date: { fontFamily: fonts.monoRegular, fontSize: 12, color: c.textTertiary },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  newButtonText: { fontFamily: fonts.sansMedium, fontSize: 13.5, color: c.textPrimary },
  scroll: { paddingHorizontal: 12, paddingBottom: 32, gap: 14 },
  scrollMobileTabs: { paddingBottom: NATIVE_TAB_CONTENT_PADDING },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 22, paddingHorizontal: 8, paddingVertical: 6 },
  heroWide: { paddingVertical: 4 },
  heroTight: { gap: 14, paddingHorizontal: 4 },
  heroText: { flex: 1 },
  heroKicker: { fontFamily: fonts.monoRegular, fontSize: 11, letterSpacing: 1.4, color: c.textTertiary },
  heroLine: { marginTop: 3, fontFamily: fonts.sansMedium, fontSize: 16, color: c.textPrimary },
  collection: { alignSelf: 'flex-start', maxWidth: '100%', marginTop: 5, borderRadius: 8, paddingVertical: 4 },
  collectionLabel: { flexDirection: 'row', gap: 4, alignItems: 'center', marginTop: 4 },
  weekCaption: { fontFamily: fonts.sansMedium, fontSize: 13 },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingLeft: GRID_PAD_LEFT,
    paddingRight: GRID_PAD_RIGHT,
  },
  gridHead: { paddingVertical: 10 },
  gridName: { flexGrow: 4, flexShrink: 0, flexBasis: GRID_NAME_MIN, minWidth: 0, paddingRight: 10 },
  gridCell: {
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: GRID_CELL_MIN,
    maxWidth: GRID_CELL_MAX,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  /**
   * Today, as one band down the whole column rather than a box per row. Each
   * row's today cell paints its own stretch, reaching over the row's padding to
   * meet the next, so the band is always exactly where the column is.
   */
  bandHead: { marginTop: -4, paddingTop: 4, marginBottom: -10, paddingBottom: 10, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  bandRow: { marginVertical: -9, paddingVertical: 9 },
  bandFoot: { marginBottom: -3, paddingBottom: 3, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
  gridDow: { fontFamily: fonts.monoRegular, fontSize: 11.5, color: c.textTertiary },
  gridDate: { fontFamily: fonts.monoRegular, fontSize: 11.5, color: c.textTertiary },
  gridStreak: { flexGrow: 3, flexShrink: 0, flexBasis: GRID_STREAK_MIN, maxWidth: GRID_STREAK_MAX, paddingLeft: 6, alignItems: 'flex-end' },
  gridStreakHead: {
    textAlign: 'right',
    fontFamily: fonts.monoRegular,
    fontSize: 11,
    letterSpacing: 1,
    color: c.textTertiary,
  },
  streakMain: { fontFamily: fonts.monoRegular, fontSize: 13, color: c.textSecondary },
  streakSub: { fontFamily: fonts.monoRegular, fontSize: 11, color: c.textTertiary, marginTop: 1 },
  habitName: { fontFamily: fonts.sansMedium, fontSize: 15, color: c.textPrimary },
  habitMeta: { marginTop: 2, fontFamily: fonts.monoRegular, fontSize: 12, color: c.textTertiary },
  cellTarget: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  cellDisc: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cellCount: { fontFamily: fonts.monoMedium, fontSize: 11 },
  cellMissed: { borderWidth: 1.3, borderStyle: 'dashed', borderColor: c.dividerStrong },
  cellOpen: { borderWidth: 1.3, borderColor: c.border },
  cellCovered: { width: 30, height: 6, borderRadius: 3 },
  cellOff: { width: 5, height: 5, borderRadius: 2.5 },
  section: { gap: 7 },
  sectionTitle: {
    paddingHorizontal: 4,
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    color: c.textTertiary,
  },
  foldRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  todayText: { flex: 1, minWidth: 0 },
  strip: { flexDirection: 'row', gap: 4, marginTop: 7 },
  stripBar: { width: 16, height: 5, borderRadius: 3, backgroundColor: c.border },
  archivedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 11 },
  archivedDot: { width: 10, height: 10, borderRadius: 3 },
  yearCard: { padding: YEAR_CARD_PAD },
  pane: { width: PANE_WIDTH, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: c.border, backgroundColor: c.surfaceMuted },
  paneContent: { padding: 20 },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: c.inverseSurface,
    shadowColor: c.shadow,
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  toastDot: { width: 9, height: 9, borderRadius: 3 },
  toastText: { fontFamily: fonts.sansMedium, fontSize: 13.5, color: c.inverseText },
  empty: { fontFamily: fonts.sansRegular, fontSize: 15, color: c.textTertiary, textAlign: 'center', lineHeight: 21 },
  emptyBlock: { alignItems: 'center', gap: 10, paddingTop: 48, paddingHorizontal: 24 },
  emptyTitle: { fontFamily: fonts.sansSemiBold, fontSize: 18, color: c.textPrimary },
  primary: { marginTop: 8, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 8 },
  primaryText: { fontFamily: fonts.sansSemiBold, fontSize: 15, color: '#fff' },
}));
