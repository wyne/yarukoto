import React, { useEffect, useRef, useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import Pressable from '../HoverPressable';
import Sheet from '../Sheet';
import NativeMenu from '../NativeMenu';
import NativeOwnedTextInput from '../NativeOwnedTextInput';
import { useColors } from '../../theme/ThemeContext';
import { useFieldFocus } from '../../theme/focus';
import { useHoverBg } from '../../theme/hover';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { LIST_COLORS } from '../../theme/colors';
import { useTasks } from '../../data/TaskContext';
import { Habit, HabitSchedule } from '../../data/types';
import { toISODate } from '../../data/dateUtils';
import { IconCheckBig, IconChevronDown, IconPlus } from '../../icons/Icons';
import MacTimeMenus from '../pickers/MacTimeMenus';
import { MAX_HABIT_REMINDERS, normalizeReminderTimes, usualCheckInTime } from '@yarukoto/domain/habits';
import { formatTime24to12 } from '../../data/dateUtils';

/** What "Add reminder" offers first: morning, then evening, then the middle of the day. */
const SUGGESTED_TIMES = ['09:00', '20:00', '12:00', '17:00'];

function nextReminderTime(taken: readonly string[]): string {
  return SUGGESTED_TIMES.find((t) => !taken.includes(t)) ?? '09:00';
}

/** The six ways a habit can ask, as the Repeats menu names them. */
type Repeat = 'daily' | 'weekdays' | 'everyDays' | 'everyWeeks' | 'perWeek' | 'perMonth';

const REPEATS: { id: Repeat; title: string }[] = [
  { id: 'daily', title: 'Every day' },
  { id: 'weekdays', title: 'On certain days' },
  { id: 'everyDays', title: 'Every few days' },
  { id: 'everyWeeks', title: 'Every few weeks' },
  { id: 'perWeek', title: 'Times a week' },
  { id: 'perMonth', title: 'Times a month' },
];

/** Monday first, as the week grid reads. `Date.getDay()` numbers. */
const WEEKDAYS: { day: number; short: string }[] = [
  { day: 1, short: 'M' },
  { day: 2, short: 'T' },
  { day: 3, short: 'W' },
  { day: 4, short: 'T' },
  { day: 5, short: 'F' },
  { day: 6, short: 'S' },
  { day: 0, short: 'S' },
];

function repeatOf(schedule: HabitSchedule): Repeat {
  switch (schedule.kind) {
    case 'daily':
      return 'daily';
    case 'weekdays':
      return 'weekdays';
    case 'interval':
      return schedule.unit === 'week' ? 'everyWeeks' : 'everyDays';
    case 'perPeriod':
      return schedule.period === 'month' ? 'perMonth' : 'perWeek';
  }
}

export type HabitEditorTarget = { kind: 'new' } | { kind: 'edit'; habit: Habit };

interface Props {
  target: HabitEditorTarget | null;
  onClose: () => void;
  /** Told the new habit's id, so the screen can select it. */
  onCreated?: (id: string) => void;
}

/**
 * Makes or changes a habit: its name, colour, and how often it asks.
 *
 * Each schedule keeps its own number while you move between them, so trying
 * "Times a week" and going back to "Every few days" doesn't lose the 3 you set.
 */
export default function HabitEditor({ target, onClose, onCreated }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const hoverBg = useHoverBg();
  const { state, addHabit, updateHabit, supportsFeature } = useTasks();
  const remindersSupported = supportsFeature('habitReminders');
  const inputRef = useRef<TextInput>(null);
  const { focusProps, focusStyle } = useFieldFocus();

  const editing = target?.kind === 'edit' ? target.habit : null;
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(LIST_COLORS[1]);
  const [repeat, setRepeat] = useState<Repeat>('daily');
  const [days, setDays] = useState<number[]>([1, 3, 5]);
  const [everyDays, setEveryDays] = useState(2);
  const [everyWeeks, setEveryWeeks] = useState(2);
  const [perWeek, setPerWeek] = useState(3);
  const [perMonth, setPerMonth] = useState(4);
  const [perDay, setPerDay] = useState(1);
  const [reminderTimes, setReminderTimes] = useState<string[]>([]);
  const [smartReminder, setSmartReminder] = useState(false);

  useEffect(() => {
    if (!target) return;
    const h = editing;
    setName(h?.name ?? '');
    setColor(h?.color ?? LIST_COLORS[1]);
    setPerDay(h?.perDay ?? 1);
    setReminderTimes(normalizeReminderTimes(h?.reminderTimes));
    setSmartReminder(h?.smartReminder === true);
    const s = h?.schedule ?? { kind: 'daily' };
    setRepeat(repeatOf(s));
    if (s.kind === 'weekdays') setDays(s.days);
    if (s.kind === 'interval') (s.unit === 'week' ? setEveryWeeks : setEveryDays)(s.every);
    if (s.kind === 'perPeriod') (s.period === 'month' ? setPerMonth : setPerWeek)(s.times);
  }, [target, editing]);

  if (!target) return <Sheet visible={false} onClose={onClose} title="Habit" children={null} />;

  const schedule = (): HabitSchedule => {
    switch (repeat) {
      case 'daily':
        return { kind: 'daily' };
      case 'weekdays':
        return days.length ? { kind: 'weekdays', days: [...days].sort() } : { kind: 'daily' };
      case 'everyDays':
        return { kind: 'interval', every: everyDays, unit: 'day' };
      case 'everyWeeks':
        return { kind: 'interval', every: everyWeeks, unit: 'week' };
      case 'perWeek':
        return { kind: 'perPeriod', times: perWeek, period: 'week' };
      case 'perMonth':
        return { kind: 'perPeriod', times: perMonth, period: 'month' };
    }
  };

  const trimmed = name.trim();
  const canSave = !!trimmed && (repeat !== 'weekdays' || days.length > 0);
  const save = () => {
    if (!canSave) return;
    // Left off entirely when the server can't keep them, so saving here never
    // clears times set where they could be kept.
    const reminders = remindersSupported ? { reminderTimes: normalizeReminderTimes(reminderTimes), smartReminder } : {};
    if (editing) {
      updateHabit(editing.id, { name: trimmed, color, schedule: schedule(), perDay, ...reminders });
    } else {
      const id = addHabit({
        name: trimmed,
        color,
        schedule: schedule(),
        perDay,
        startDate: toISODate(new Date()),
        ...reminders,
      });
      onCreated?.(id);
    }
    onClose();
  };

  // What a smart reminder has learned so far, for the habit being edited.
  const learned = editing ? usualCheckInTime(state.habitCheckIns ?? [], editing, toISODate(new Date())) : null;
  const smartHint = learned
    ? `Usually done around ${formatTime24to12(learned.usual)}, so it reminds at ${formatTime24to12(learned.remindAt)}.`
    : 'Learns when you usually do it from your check-ins, and starts after a few days of them.';

  const hint = (() => {
    switch (repeat) {
      case 'everyDays':
        return `Due again ${everyDays} days after you last did it.`;
      case 'everyWeeks':
        return `Due again ${everyWeeks} weeks after you last did it.`;
      case 'perWeek':
        return 'Any day counts. Weeks start on Monday.';
      case 'perMonth':
        return 'Any day of the month counts.';
      case 'weekdays':
        return 'Days off never break a streak.';
      default:
        return null;
    }
  })();

  return (
    <Sheet
      visible
      onClose={onClose}
      title={editing ? 'Edit Habit' : 'New Habit'}
      dialogWidth={480}
      keyboard
      scroll
      onShow={() => !editing && inputRef.current?.focus()}
      onCancel={onClose}
      onConfirm={save}
      confirmLabel={editing ? 'Save' : 'Add Habit'}
      confirmDisabled={!canSave}
    >
      <Field label="Name">
        <NativeOwnedTextInput
          ref={inputRef}
          sheet
          syncKey={editing?.id ?? 'new'}
          value={name}
          onChangeText={setName}
          placeholder="e.g. Stretch"
          placeholderTextColor={colors.textFaint}
          style={[styles.input, focusStyle]}
          {...focusProps}
          onSubmitEditing={save}
          returnKeyType="done"
        />
      </Field>

      <Field label="Color">
        <View style={styles.swatches}>
          {LIST_COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => setColor(c)}
              accessibilityRole="radio"
              accessibilityState={{ selected: color === c }}
              accessibilityLabel={c}
              style={[styles.swatchRing, color === c && { borderColor: colors.textPrimary }]}
            >
              <View style={[styles.swatch, { backgroundColor: c }]} />
            </Pressable>
          ))}
        </View>
      </Field>

      <Field label="Repeats">
        <NativeMenu
          actions={REPEATS.map((r) => ({ id: r.id, title: r.title, state: r.id === repeat ? 'on' : 'off' }))}
          onPressAction={({ nativeEvent }) => setRepeat(nativeEvent.event as Repeat)}
        >
          <View style={styles.popup}>
            <Text style={styles.popupText}>{REPEATS.find((r) => r.id === repeat)?.title}</Text>
            <IconChevronDown size={11} color={colors.textSecondary} />
          </View>
        </NativeMenu>
      </Field>

      {repeat === 'weekdays' && (
        <Field label="On">
          <View style={styles.days}>
            {WEEKDAYS.map(({ day, short }) => {
              const on = days.includes(day);
              return (
                <Pressable
                  key={day}
                  onPress={() => setDays((d) => (on ? d.filter((x) => x !== day) : [...d, day]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={hoverBg([styles.day, on && { backgroundColor: color, borderColor: color }], on)}
                >
                  <Text style={[styles.dayText, on && { color: '#fff' }]}>{short}</Text>
                </Pressable>
              );
            })}
          </View>
        </Field>
      )}
      {repeat === 'everyDays' && (
        <Field label="Every">
          <Stepper value={everyDays} min={2} max={60} onChange={setEveryDays} unit="days" />
        </Field>
      )}
      {repeat === 'everyWeeks' && (
        <Field label="Every">
          <Stepper value={everyWeeks} min={1} max={26} onChange={setEveryWeeks} unit={everyWeeks === 1 ? 'week' : 'weeks'} />
        </Field>
      )}
      {repeat === 'perWeek' && (
        <Field label="Target">
          <Stepper value={perWeek} min={1} max={7} onChange={setPerWeek} unit={perWeek === 1 ? 'time a week' : 'times a week'} />
        </Field>
      )}
      {repeat === 'perMonth' && (
        <Field label="Target">
          <Stepper value={perMonth} min={1} max={31} onChange={setPerMonth} unit={perMonth === 1 ? 'time a month' : 'times a month'} />
        </Field>
      )}
      {!!hint && <Text style={styles.hint}>{hint}</Text>}

      <Field label="Each day">
        <Stepper value={perDay} min={1} max={30} onChange={setPerDay} unit={perDay === 1 ? 'check-in' : 'check-ins, like glasses of water'} />
      </Field>

      {remindersSupported && (
        <Field label="Remind me">
          {reminderTimes.map((time, i) => (
            <View key={i} style={styles.reminderRow}>
              <MacTimeMenus
                value={time}
                onChange={(next) => setReminderTimes((all) => all.map((t, j) => (j === i ? next : t)))}
              />
              <Pressable
                onPress={() => setReminderTimes((all) => all.filter((_, j) => j !== i))}
                accessibilityLabel="Remove reminder"
                style={hoverBg(styles.removeBtn)}
              >
                <Text style={styles.removeGlyph}>×</Text>
              </Pressable>
            </View>
          ))}
          <Pressable
            onPress={() => setSmartReminder((on) => !on)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: smartReminder }}
            style={hoverBg(styles.smartRow)}
          >
            <View style={[styles.checkbox, smartReminder && { backgroundColor: color, borderColor: color }]}>
              {smartReminder && <IconCheckBig size={12} color="#fff" strokeWidth={2.4} />}
            </View>
            <Text style={styles.smartText}>Before I usually do it</Text>
          </Pressable>
          {smartReminder && <Text style={styles.smartHint}>{smartHint}</Text>}
          {reminderTimes.length < MAX_HABIT_REMINDERS && (
            <Pressable
              onPress={() => setReminderTimes((all) => [...all, nextReminderTime(all)])}
              accessibilityRole="button"
              style={hoverBg(styles.addReminder)}
            >
              <IconPlus size={13} color={colors.textSecondary} />
              <Text style={styles.addReminderText}>{reminderTimes.length ? 'Add another time' : 'Add reminder'}</Text>
            </Pressable>
          )}
        </Field>
      )}
      {remindersSupported && (reminderTimes.length > 0 || smartReminder) && (
        <Text style={styles.hint}>
          {Platform.OS === 'web'
            ? 'Sent by the iPhone, Android and Mac apps on days it asks for, unless it is already done.'
            : 'Sent on days it asks for, unless it is already done.'}
        </Text>
      )}

      {!!editing && (
        <Text style={[styles.hint, { marginTop: 6 }]}>
          Started {editing.startDate}. Changing the schedule rereads the history you already have.
        </Text>
      )}
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function Stepper({
  value,
  min,
  max,
  onChange,
  unit,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  unit: string;
}) {
  const styles = useStyles();
  const hoverBg = useHoverBg();
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepper}>
        <Pressable
          onPress={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
          accessibilityLabel="Fewer"
          style={hoverBg([styles.stepBtn, value <= min && styles.dim], value <= min)}
        >
          <Text style={styles.stepGlyph}>−</Text>
        </Pressable>
        <Text style={styles.stepValue}>{value}</Text>
        <Pressable
          onPress={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          accessibilityLabel="More"
          style={hoverBg([styles.stepBtn, value >= max && styles.dim], value >= max)}
        >
          <Text style={styles.stepGlyph}>+</Text>
        </Pressable>
      </View>
      <Text style={styles.unit}>{unit}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  field: { marginBottom: 16 },
  label: {
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.textTertiary,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: fonts.sansRegular,
    fontSize: 16,
    color: c.textPrimary,
    backgroundColor: c.surface,
  },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  swatchRing: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: { width: 22, height: 22, borderRadius: 11 },
  popup: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: c.surface,
  },
  popupText: { fontFamily: fonts.sansMedium, fontSize: 15, color: c.textPrimary },
  days: { flexDirection: 'row', gap: 6 },
  day: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: { fontFamily: fonts.sansMedium, fontSize: 14, color: c.textSecondary },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    backgroundColor: c.surface,
    overflow: 'hidden',
  },
  stepBtn: { paddingHorizontal: 13, paddingVertical: 6 },
  stepGlyph: { fontFamily: fonts.sansMedium, fontSize: 18, color: c.textPrimary },
  stepValue: {
    minWidth: 34,
    textAlign: 'center',
    fontFamily: fonts.monoMedium,
    fontSize: 15,
    color: c.textPrimary,
  },
  dim: { opacity: 0.35 },
  unit: { flexShrink: 1, fontFamily: fonts.sansRegular, fontSize: 14, color: c.textSecondary },
  reminderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, alignSelf: 'flex-start' },
  removeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  removeGlyph: { fontFamily: fonts.sansMedium, fontSize: 20, color: c.textTertiary },
  smartRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 7,
    paddingVertical: 6,
    paddingRight: 10,
    marginBottom: 4,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: c.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smartText: { fontFamily: fonts.sansMedium, fontSize: 15, color: c.textPrimary },
  smartHint: { fontFamily: fonts.sansRegular, fontSize: 13, color: c.textTertiary, marginBottom: 10, marginLeft: 30 },
  addReminder: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: c.border,
    borderStyle: 'dashed',
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  addReminderText: { fontFamily: fonts.sansMedium, fontSize: 14, color: c.textSecondary },
  hint: { fontFamily: fonts.sansRegular, fontSize: 13, color: c.textTertiary, marginTop: -8, marginBottom: 16 },
}));
