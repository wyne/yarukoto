import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Pressable from '../components/HoverPressable';
import Card from '../components/Card';
import Divider from '../components/Divider';
import GlassIconButton from '../components/GlassIconButton';
import Sheet from '../components/Sheet';
import HabitCheckButton from '../components/habits/HabitCheckButton';
import DayRing, { RingSegment } from '../components/habits/DayRing';
import CraneField from '../components/habits/CraneField';
import HabitDetail from '../components/habits/HabitDetail';
import HabitEditor, { HabitEditorTarget } from '../components/habits/HabitEditor';
import { useAccent, useColors } from '../theme/ThemeContext';
import { useHoverBg } from '../theme/hover';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useSidebar } from '../navigation/SidebarContext';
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
const SINCE = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
/** Width of the habit pane beside the grid, on the desktop. */
const PANE_WIDTH = 340;
/** How long the "+1 crane" note stays. */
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
 * Habits: the day's ring, each habit's week, and the cranes they have folded.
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
  const today = useToday();
  const [editor, setEditor] = useState<HabitEditorTarget | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const [toast, setToast] = useState<{ key: number; text: string; color: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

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

  /** Every kept day as a crane in its habit's colour, oldest first. */
  const cranes = useMemo(() => {
    const out: { date: string; order: number; color: string }[] = [];
    for (const h of all) {
      for (const [date, count] of index.get(h.id) ?? []) {
        if (count >= h.perDay && date >= h.startDate) out.push({ date, order: h.order, color: h.color });
      }
    }
    out.sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));
    return out.map((c) => c.color);
  }, [all, index]);
  const legend = useMemo(
    () =>
      all
        .map((h) => {
          let count = 0;
          for (const [date, n] of index.get(h.id) ?? []) if (n >= h.perDay && date >= h.startDate) count++;
          return { id: h.id, name: h.name, color: h.color, count };
        })
        .filter((l) => l.count > 0)
        .sort((a, b) => b.count - a.count),
    [all, index]
  );
  const since = all.length ? all.reduce((min, h) => (h.startDate < min ? h.startDate : min), all[0].startDate) : undefined;

  // The week of perfect days, Monday first, for the dots under the ring.
  const week = useMemo(() => {
    const monday = shiftDate(today, -((fromISODate(today).getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => {
      const date = shiftDate(monday, i);
      return { date, future: date > today, perfect: date <= today && daySummary(index, habits, date).perfect };
    });
  }, [index, habits, today]);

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

  /**
   * One tap on a habit's day: a step toward its count, or the whole day undone
   * once it is already done. Telling the streak afterwards is the reward.
   */
  const tap = useCallback(
    (habit: Habit, date: string) => {
      const count = countOn(index, habit.id, date);
      const done = count >= habit.perDay;
      const next = done ? 0 : count + 1;
      setCheckIn(habit.id, date, next);
      if (next < habit.perDay) {
        if (next > 0) hapticAction();
        return;
      }
      hapticAction();
      const after = indexCheckIns([
        ...state.habitCheckIns.filter((c) => !(c.habitId === habit.id && c.date === date)),
        { id: '', habitId: habit.id, date, count: next, updatedAt: '' },
      ]);
      if (date === today) {
        const streak = habitStreak(after, habit, today);
        const nowPerfect = daySummary(after, habits, today).perfect;
        if (nowPerfect && !summary.perfect) {
          hapticCelebrate();
          showToast('Perfect day. Every habit kept.', habit.color);
        } else {
          showToast(`+1 crane · ${streakPhrase(streak)}`, habit.color);
        }
      }
    },
    [index, setCheckIn, state.habitCheckIns, today, habits, summary.perfect, showToast]
  );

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

  const hero = habits.length > 0 && (
    <View style={[styles.hero, wide && styles.heroWide]}>
      <DayRing
        segments={segments}
        size={wide ? 132 : 120}
        label={summary.asked.length ? `${summary.done}/${summary.asked.length}` : '—'}
        caption={summary.perfect ? 'perfect day' : 'today'}
      />
      <View style={styles.heroText}>
        <Text style={styles.heroKicker}>TODAY</Text>
        <Text style={styles.heroLine}>
          {summary.asked.length === 0
            ? 'Nothing asked of you today.'
            : summary.perfect
              ? 'Every habit kept.'
              : `${summary.asked.length - summary.done} more for a perfect day`}
        </Text>
        <View style={styles.weekDots}>
          {week.map((d) => (
            <View
              key={d.date}
              style={[
                styles.weekDot,
                d.perfect && { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
                d.date === today && !d.perfect && { borderColor: accent, borderWidth: 2 },
                d.future && { opacity: 0.4 },
              ]}
            />
          ))}
        </View>
        <Text style={styles.weekCaption}>perfect days this week</Text>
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
        Something to do every day, a few times a week, or every few days. Each day you keep it folds a paper crane.
      </Text>
      <Pressable onPress={() => setEditor({ kind: 'new' })} style={[styles.primary, { backgroundColor: accent }]}>
        <Text style={styles.primaryText}>New Habit</Text>
      </Pressable>
    </View>
  ) : wide ? (
    <>
      {hero}
      <WeekGrid habits={habits} index={index} today={today} selectedId={selectedId} onSelect={setSelectedId} onTap={onTap} />
      <ArchivedList habits={archived} open={showArchived} onToggle={() => setShowArchived((v) => !v)} onSelect={setSelectedId} />
      <Card style={styles.cranesCard}>
        <CraneField cranes={cranes} since={since && SINCE.format(fromISODate(since))} legend={legend} side />
      </Card>
    </>
  ) : (
    <>
      {hero}
      <TodayList habits={habits} index={index} today={today} showLater={showLater} onToggleLater={() => setShowLater((v) => !v)} onTap={onTap} onOpen={setSelectedId} />
      <ArchivedList habits={archived} open={showArchived} onToggle={() => setShowArchived((v) => !v)} onSelect={setSelectedId} />
      <Card style={styles.cranesCard}>
        <CraneField cranes={cranes} since={since && SINCE.format(fromISODate(since))} />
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
        {wide && selected && (
          <ScrollView style={styles.pane} contentContainerStyle={styles.paneContent}>
            <HabitDetail
              key={selected.id}
              habit={selected}
              index={index}
              today={today}
              onEdit={() => setEditor({ kind: 'edit', habit: selected })}
              onDeleted={() => setSelectedId(null)}
            />
          </ScrollView>
        )}
      </View>
      {!wide && (
        <Sheet visible={!!selected} onClose={() => setSelectedId(null)} title={selected?.name ?? 'Habit'} scroll maxHeight={720}>
          {selected && (
            <HabitDetail
              habit={selected}
              index={index}
              today={today}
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
      <HabitEditor target={editor} onClose={() => setEditor(null)} onCreated={(id) => wide && setSelectedId(id)} />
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
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6)), [today]);

  return (
    <Card>
      <View style={[styles.gridRow, styles.gridHead]}>
        <View style={styles.gridName} />
        {days.map((d) => (
          <View key={d} style={styles.gridCell}>
            <Text style={[styles.gridDow, d === today && { color: accent }]}>{DOW.format(fromISODate(d))}</Text>
            <Text style={[styles.gridDate, d === today && { color: accent }]}>{Number(d.slice(8))}</Text>
          </View>
        ))}
        <Text style={[styles.gridStreak, styles.gridStreakHead]}>STREAK</Text>
      </View>
      {habits.map((habit, i) => {
        const cells = days.map((d) => ({ date: d, state: habitDayState(index, habit, d, today), count: countOn(index, habit.id, d) }));
        const s = standing(index, habit, today);
        return (
          <WeekRow
            key={habit.id}
            habit={habit}
            first={i === 0}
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
    </Card>
  );
}

/**
 * One habit's week. A check-off changes one row, so each row renders only when
 * its own days, standing or selection change — the rest of the grid stays put
 * while the burst plays. `sig` is everything the row shows from the index.
 */
const WeekRow = React.memo(
  function WeekRow({
    habit,
    first,
    today,
    selected: on,
    cells,
    standing: s,
    onSelect,
    onTap,
  }: {
    habit: Habit;
    first: boolean;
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
            <View key={d} style={[styles.gridCell, d === today && !on && styles.todayCol]}>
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
/** How long a checked row holds its place before it moves to Done. */
const SETTLE_MS = 1100;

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
  // moving it at once would remount its button and cut the burst off.
  const [pinned, setPinned] = useState<ReadonlyMap<string, Group>>(new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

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
      if (group) {
        clearTimeout(timers.current.get(habit.id));
        setPinned((m) => new Map(m).set(habit.id, group));
        timers.current.set(
          habit.id,
          setTimeout(() => {
            timers.current.delete(habit.id);
            setPinned((m) => {
              const next = new Map(m);
              next.delete(habit.id);
              return next;
            });
          }, SETTLE_MS)
        );
      }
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
  heroText: { flex: 1 },
  heroKicker: { fontFamily: fonts.monoRegular, fontSize: 11, letterSpacing: 1.4, color: c.textTertiary },
  heroLine: { marginTop: 3, fontFamily: fonts.sansMedium, fontSize: 16, color: c.textPrimary },
  weekDots: { flexDirection: 'row', gap: 6, marginTop: 12 },
  weekDot: { width: 15, height: 15, borderRadius: 7.5, borderWidth: 1.5, borderColor: c.ringNone },
  weekCaption: { marginTop: 6, fontFamily: fonts.monoRegular, fontSize: 11, color: c.textTertiary },
  gridRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingLeft: 16, paddingRight: 14 },
  gridHead: { paddingVertical: 10 },
  gridName: { flex: 1, minWidth: 120, paddingRight: 10 },
  gridCell: { width: 46, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  todayCol: { backgroundColor: c.selectedRowBg, opacity: 0.999 },
  gridDow: { fontFamily: fonts.monoRegular, fontSize: 11.5, color: c.textTertiary },
  gridDate: { fontFamily: fonts.monoRegular, fontSize: 11.5, color: c.textTertiary },
  gridStreak: { width: 150, alignItems: 'flex-end' },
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
  cranesCard: { padding: 16 },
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
