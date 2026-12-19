import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import Pressable from '../HoverPressable';
import { useColors } from '../../theme/ThemeContext';
import { useHoverBg } from '../../theme/hover';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useTasks } from '../../data/TaskContext';
import { Habit } from '../../data/types';
import { confirmDestructive } from '../../data/confirm';
import { IconChevronLeft, IconChevronRight } from '../../icons/Icons';
import {
  CheckInIndex,
  countOn,
  habitDayState,
  habitStreak,
  nextDue,
  normalizeReminderTimes,
  periodProgress,
  scheduleLabel,
  streakLabel,
} from '@yarukoto/domain/habits';
import { formatTime24to12, fromISODate, toISODate } from '../../data/dateUtils';

interface Props {
  habit: Habit;
  index: CheckInIndex;
  today: string;
  onEdit: () => void;
  onCheckIn: (habit: Habit, date: string, count: number) => void;
  /** Called after the habit is deleted, so whatever shows it can let go. */
  onDeleted?: () => void;
}

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const SHORT_DATE = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const WEEKDAY_HEADS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * One habit: how it's going, its month, and what can be done to it.
 *
 * The month is also where past days are fixed — a day you forgot to tick is
 * one tap here, and the streaks above follow at once.
 */
export default function HabitDetail({ habit, index, today, onEdit, onCheckIn, onDeleted }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const hoverBg = useHoverBg();
  const { updateHabit, deleteHabit, supportsFeature } = useTasks();
  const [month, setMonth] = useState(() => today.slice(0, 7));

  const streak = habitStreak(index, habit, today);
  const progress = periodProgress(index, habit, today);
  const due = nextDue(index, habit, today);
  const total = useMemo(() => {
    let n = 0;
    for (const [date, count] of index.get(habit.id) ?? []) if (count >= habit.perDay && date >= habit.startDate) n++;
    return n;
  }, [index, habit]);

  const cells = useMemo(() => {
    const first = fromISODate(`${month}-01`);
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: days }, (_, i) => toISODate(new Date(first.getFullYear(), first.getMonth(), i + 1))),
    ];
  }, [month]);

  const shiftMonth = (delta: number) => {
    const d = fromISODate(`${month}-01`);
    setMonth(toISODate(new Date(d.getFullYear(), d.getMonth() + delta, 1)).slice(0, 7));
  };

  const subtitle = progress
    ? `${progress.done} of ${progress.target} this ${progress.period}`
    : due && due > today
      ? `Next due ${SHORT_DATE.format(fromISODate(due))}`
      : scheduleLabel(habit);

  const reminders = normalizeReminderTimes(habit.reminderTimes);
  // Hidden, never cleared, where the server can't keep reminders: the editor
  // hides them there too, and the stored times stay for when it can.
  const reminderLabel = !supportsFeature('habitReminders') ? '' : [
    ...(reminders.length ? [`Reminds at ${reminders.map(formatTime24to12).join(', ')}`] : []),
    ...(habit.smartReminder ? [reminders.length ? 'and before you usually do it' : 'Reminds before you usually do it'] : []),
  ].join(' ');

  const remove = () =>
    confirmDestructive(`Delete "${habit.name}"?`, 'Its history goes with it. Archive it instead to keep the record.', () => {
      deleteHabit(habit.id);
      onDeleted?.();
    });

  return (
    <View>
      <View style={styles.titleRow}>
        <View style={[styles.dot, { backgroundColor: habit.color }]} />
        <Text style={styles.title} numberOfLines={2}>
          {habit.name}
        </Text>
      </View>
      <Text style={styles.subtitle}>
        {scheduleLabel(habit)}
        {subtitle !== scheduleLabel(habit) ? ` · ${subtitle}` : ''}
        {reminderLabel ? ` · ${reminderLabel}` : ''}
      </Text>

      <View style={styles.stats}>
        <Stat value={String(streak.current)} label={streak.unit === 'time' ? 'IN A ROW' : `${streak.unit.toUpperCase()} STREAK`} />
        <Stat value={String(streak.best)} label="BEST" />
        <Stat value={String(total)} label="DAYS KEPT" />
      </View>

      <View style={styles.monthHead}>
        <Text style={styles.monthTitle}>{MONTH.format(fromISODate(`${month}-01`))}</Text>
        <View style={styles.monthNav}>
          <Pressable onPress={() => shiftMonth(-1)} accessibilityLabel="Previous month" style={hoverBg(styles.navBtn)}>
            <IconChevronLeft size={13} color={colors.textSecondary} />
          </Pressable>
          <Pressable
            onPress={() => shiftMonth(1)}
            disabled={month >= today.slice(0, 7)}
            accessibilityLabel="Next month"
            style={hoverBg([styles.navBtn, month >= today.slice(0, 7) && { opacity: 0.3 }])}
          >
            <IconChevronRight size={13} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>
      <View style={styles.grid}>
        {WEEKDAY_HEADS.map((d, i) => (
          <Text key={`h${i}`} style={styles.head}>
            {d}
          </Text>
        ))}
        {cells.map((date, i) => {
          if (!date) return <View key={`e${i}`} style={styles.cell} />;
          const state = habitDayState(index, habit, date, today);
          const count = countOn(index, habit.id, date);
          const editable = date <= today && date >= habit.startDate;
          const filled = state === 'done';
          return (
            <Pressable
              key={date}
              disabled={!editable}
              onPress={() => onCheckIn(habit, date, filled ? 0 : habit.perDay)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: filled }}
              accessibilityLabel={SHORT_DATE.format(fromISODate(date))}
              style={hoverBg(styles.cell, !editable)}
            >
              <View
                style={[
                  styles.day,
                  filled && { backgroundColor: habit.color },
                  state === 'partial' && { backgroundColor: `${habit.color}40` },
                  state === 'covered' && { backgroundColor: `${habit.color}1f` },
                  state === 'missed' && styles.missed,
                  date === today && styles.today,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    filled && { color: '#fff' },
                    (state === 'none' || state === 'off') && { color: colors.textFaint },
                  ]}
                >
                  {Number(date.slice(8))}
                </Text>
                {state === 'partial' && <Text style={[styles.partial, { color: habit.color }]}>{count}</Text>}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.actions}>
        <Pressable onPress={onEdit} style={hoverBg(styles.action)}>
          <Text style={styles.actionText}>Edit…</Text>
        </Pressable>
        <Pressable
          onPress={() => updateHabit(habit.id, { archivedAt: habit.archivedAt ? undefined : new Date().toISOString() })}
          style={hoverBg(styles.action)}
        >
          <Text style={styles.actionText}>{habit.archivedAt ? 'Restore' : 'Archive'}</Text>
        </Pressable>
        <Pressable onPress={remove} style={hoverBg(styles.action)}>
          <Text style={[styles.actionText, { color: colors.priorityHigh }]}>Delete</Text>
        </Pressable>
      </View>
      <Text style={styles.footnote}>
        Started {SHORT_DATE.format(fromISODate(habit.startDate))} · best run {streakLabel(streak, streak.best)}
      </Text>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 14, height: 14, borderRadius: 4 },
  title: { flex: 1, fontFamily: fonts.sansSemiBold, fontSize: 20, color: c.textPrimary },
  subtitle: { marginTop: 4, fontFamily: fonts.monoRegular, fontSize: 12, color: c.textTertiary },
  stats: { flexDirection: 'row', gap: 8, marginTop: 16 },
  stat: {
    flex: 1,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  statValue: { fontFamily: fonts.sansSemiBold, fontSize: 22, color: c.textPrimary },
  statLabel: { fontFamily: fonts.monoRegular, fontSize: 10.5, letterSpacing: 0.6, color: c.textTertiary },
  monthHead: { flexDirection: 'row', alignItems: 'center', marginTop: 20, marginBottom: 8 },
  monthTitle: {
    flex: 1,
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.textTertiary,
  },
  monthNav: { flexDirection: 'row', gap: 2 },
  navBtn: { padding: 6, borderRadius: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  head: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    fontFamily: fonts.monoRegular,
    fontSize: 10.5,
    color: c.textTertiary,
    paddingBottom: 4,
  },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 2.5, borderRadius: 8 },
  day: {
    flex: 1,
    borderRadius: 7,
    backgroundColor: c.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missed: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: c.dividerStrong },
  today: { borderWidth: 2, borderColor: c.textPrimary },
  dayText: { fontFamily: fonts.monoRegular, fontSize: 11.5, color: c.textSecondary },
  partial: { position: 'absolute', bottom: 1, fontFamily: fonts.monoMedium, fontSize: 8 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 18 },
  action: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: c.surface,
  },
  actionText: { fontFamily: fonts.sansMedium, fontSize: 13.5, color: c.textPrimary },
  footnote: { marginTop: 12, fontFamily: fonts.monoRegular, fontSize: 11, color: c.textTertiary },
}));
