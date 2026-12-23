import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleProp, Text, View, ViewStyle } from 'react-native';
import MenuView, { type MenuAction, type NativeActionEvent } from '../NativeMenu';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import Picker from '@expo/ui/community/picker';
import { dismissKeyboard } from '../../data/keyboard';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useAccent, useColors, useScheme } from '../../theme/ThemeContext';
import { formatTime24to12, toISODate } from '../../data/dateUtils';
import {
  DEFAULT_REMINDER_TIME,
  isReminderTime,
  createReminder,
  formatReminder,
  hasReminder,
  normalizeReminders,
  reminderKey,
  reminderOffsetOptions,
  reminderOffsetUnit,
  reminderPresets,
  snapReminderOffset,
  type ReminderOffsetUnit,
} from '../../data/reminders';
import type { TaskReminder } from '../../data/types';
import { useNativeDateTimePicker } from '../../navigation/DateTimePickerContext';
import Sheet from '../Sheet';
import { measureAnchor, type PopoverAnchor } from '../Popover';
import { MAC } from '../../data/platform';
import MacTimeMenus from './MacTimeMenus';

const TOGGLE_ID_PREFIX = 'toggle|';

const UNIT_TABS: ReminderOffsetUnit[] = ['day', 'week'];
const UNIT_TAB_LABELS: Record<ReminderOffsetUnit, string> = { day: 'Day', week: 'Week' };

/**
 * Whether the time is picked in the sheet itself, beside the offset.
 *
 * iOS only: a wheel on a phone or iPad, menus on the Mac. Material's spinner is
 * a text field rather than a wheel, so elsewhere the time keeps a button through
 * to the app's own picker screen.
 */
const INLINE_TIME = Platform.OS === 'ios';

/**
 * The web has neither a wheel nor a native menu. `Picker` falls back to a bare
 * `<select>` there, which takes the wheel's height and none of the theme, so the
 * offset is stepped instead, as the repeat panel steps its interval, and the
 * menu's quick choices live in the panel.
 */
const WEB = Platform.OS === 'web';

/**
 * Wheel geometry, gathered here because it is the only lever on the selection
 * capsule. Each wheel hands its host width straight to the capsule drawn behind
 * the chosen rung, so these widths are the capsule widths.
 *
 * Deliberately overcorrected: narrow enough that the time wheel may compress,
 * to establish whether the capsule is bounded by the host at all. If the two
 * still meet at these numbers, the width is not what governs it.
 */
const WHEEL_HEIGHT = 216;
const OFFSET_WHEEL_WIDTH = 96;
const TIME_WHEEL_WIDTH = 132;
const WHEEL_GAP = 36;

/** The wheel is a clock, so only the time on this Date is ever read back. */
function dateForTime(time: string): Date {
  const [hours, minutes] = time.split(':').map(Number);
  const value = new Date();
  value.setHours(hours, minutes, 0, 0);
  return value;
}

function timeFromDate(value: Date): string {
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

interface Props {
  reminders?: TaskReminder[];
  dueTime?: string;
  onChange: (reminders: TaskReminder[]) => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

function presetToggleId(preset: Pick<TaskReminder, 'offsetDays' | 'time'>): string {
  return `${TOGGLE_ID_PREFIX}${preset.offsetDays}|${preset.time}`;
}

function parsePresetToggleId(id: string): Pick<TaskReminder, 'offsetDays' | 'time'> | null {
  if (!id.startsWith(TOGGLE_ID_PREFIX)) return null;
  const [days, time] = id.slice(TOGGLE_ID_PREFIX.length).split('|');
  const offsetDays = Number(days);
  if (!Number.isInteger(offsetDays) || !time || !isReminderTime(time)) return null;
  return { offsetDays, time };
}

export default function ReminderQuickMenu({ reminders: rawReminders, dueTime, onChange, children, style }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  const scheme = useScheme();
  const presentDateTimePicker = useNativeDateTimePicker();
  const reminders = normalizeReminders(rawReminders);
  const presets = useMemo(() => reminderPresets(dueTime), [dueTime]);
  const presetKeys = useMemo(() => new Set(presets.map(reminderKey)), [presets]);
  const customReminders = reminders.filter((reminder) => !presetKeys.has(reminderKey(reminder)));
  const [customOpen, setCustomOpen] = useState(false);
  // Where the trigger sits, so the desktop can open the custom panel beside it.
  const triggerRef = useRef<View>(null);
  const [customAnchor, setCustomAnchor] = useState<PopoverAnchor | null>(null);
  // Both are only ever written from a wheel rung, so neither can hold a value
  // the model would reject — there is no invalid state for the sheet to guard
  // against or explain.
  const [customOffset, setCustomOffset] = useState(1);
  const [customTime, setCustomTime] = useState(DEFAULT_REMINDER_TIME);
  const [offsetUnit, setOffsetUnit] = useState<ReminderOffsetUnit>('day');
  const offsetOptions = useMemo(() => reminderOffsetOptions(offsetUnit), [offsetUnit]);
  const offsetIndex = Math.max(0, offsetOptions.findIndex((option) => option.offsetDays === customOffset));
  const customExists = hasReminder(reminders, { offsetDays: customOffset, time: customTime });

  // Switching units moves the wheel to the nearest rung the new one has, so the
  // selection stays somewhere the user can see rather than snapping to the top.
  const changeUnit = (unit: ReminderOffsetUnit) => {
    setOffsetUnit(unit);
    setCustomOffset((current) => snapReminderOffset(current, unit));
  };

  const add = (offsetDays: number, time: string) => {
    if (hasReminder(reminders, { offsetDays, time })) return;
    onChange([...reminders, createReminder(offsetDays, time)]);
  };

  const removeById = (id: string) => {
    onChange(reminders.filter((reminder) => reminder.id !== id));
  };

  const toggle = (offsetDays: number, time: string) => {
    const existing = reminders.find((reminder) => reminder.offsetDays === offsetDays && reminder.time === time);
    if (existing) removeById(existing.id);
    else add(offsetDays, time);
  };

  const openCustom = () => {
    dismissKeyboard();
    setOffsetUnit(reminderOffsetUnit(customOffset));
    const trigger = triggerRef.current;
    if (!trigger) {
      setCustomOpen(true);
      return;
    }
    trigger.measureInWindow((x, y, width, height) => {
      setCustomAnchor({ x, y, width, height });
      setCustomOpen(true);
    });
  };

  const pickTime = (e: { currentTarget: unknown }) => {
    dismissKeyboard();
    measureAnchor(e, (anchor) => presentDateTimePicker({
      anchor,
      mode: 'time',
      date: toISODate(new Date()),
      time: customTime,
      onChange: (_, time) => {
        if (time) setCustomTime(time);
      },
    }));
  };

  const addCustom = () => {
    if (customExists) return;
    add(customOffset, customTime);
    setCustomOpen(false);
  };

  // The menu's own title is the one heading. Its sections are untitled, so
  // they read as groups under it rather than as headings stacked beneath it.
  const actions: MenuAction[] = [
    {
      id: 'presets',
      title: '',
      displayInline: true,
      subactions: presets.map((preset) => ({
        id: presetToggleId(preset),
        title: preset.label,
        state: hasReminder(reminders, preset) ? 'on' as const : 'off' as const,
      })),
    },
    ...(customReminders.length > 0
      ? [
          {
            id: 'set',
            title: '',
            displayInline: true,
            subactions: customReminders.map((reminder) => ({
              id: `remove:${reminder.id}`,
              title: formatReminder(reminder),
              state: 'on' as const,
            })),
          },
        ]
      : []),
    { id: 'custom', title: 'Custom...', image: 'slider.horizontal.3' as const },
    ...(reminders.length > 0
      ? [{ id: 'clear', title: 'Clear all', image: 'xmark.circle' as const, attributes: { destructive: true } }]
      : []),
  ];

  const handleAction = ({ nativeEvent }: NativeActionEvent) => {
    const id = nativeEvent.event;
    if (id === 'custom') {
      openCustom();
      return;
    }
    if (id === 'clear') {
      onChange([]);
      return;
    }
    if (id.startsWith('remove:')) {
      removeById(id.slice('remove:'.length));
      return;
    }
    const preset = parsePresetToggleId(id);
    if (preset) {
      toggle(preset.offsetDays, preset.time);
    }
  };

  const trigger =
    Platform.OS === 'web' ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reminders"
        style={style}
        onPress={openCustom}
      >
        {children}
      </Pressable>
    ) : (
      <MenuView title="Reminders" actions={actions} onPressAction={handleAction} style={style}>
        {children}
      </MenuView>
    );

  return (
    <>
      {/*
        Measured for the anchor. It takes the caller's layout too, as a row so
        the trigger inside keeps sizing along the same axis it did without it.
      */}
      <View ref={triggerRef} collapsable={false} style={[style, styles.triggerFrame]}>
        {trigger}
      </View>
      <Sheet
        visible={customOpen}
        onClose={() => setCustomOpen(false)}
        title={WEB ? 'Reminders' : 'Custom reminder'}
        anchor={customAnchor}
        popoverWidth={320}
        stackBehavior="push"
        onCancel={() => setCustomOpen(false)}
        onConfirm={addCustom}
        confirmLabel="Add reminder"
        confirmDisabled={customExists}
      >
        <View style={styles.sheetBody}>
          {WEB && (
            <View style={styles.presets}>
              {presets.map((preset) => {
                const on = hasReminder(reminders, preset);
                return (
                  <Pressable
                    key={presetToggleId(preset)}
                    style={[styles.preset, on && { borderColor: accent }]}
                    onPress={() => toggle(preset.offsetDays, preset.time)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.presetText, on && { color: accent }]}>{preset.label}</Text>
                  </Pressable>
                );
              })}
              {customReminders.map((reminder) => (
                <Pressable
                  key={reminder.id}
                  style={[styles.preset, { borderColor: accent }]}
                  onPress={() => removeById(reminder.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${formatReminder(reminder)}`}
                  accessibilityState={{ selected: true }}
                >
                  <Text style={[styles.presetText, { color: accent }]}>{formatReminder(reminder)}  ×</Text>
                </Pressable>
              ))}
              {reminders.length > 0 && (
                <Pressable style={styles.preset} onPress={() => onChange([])} accessibilityRole="button">
                  <Text style={styles.presetText}>Clear all</Text>
                </Pressable>
              )}
            </View>
          )}
          {WEB && <Text style={styles.sectionLabel}>Custom</Text>}

          {/*
            Drawn here rather than with the native segmented control: that one
            is a SwiftUI Host, and inside the sheet it rendered but never took a
            tap. This also themes with the app instead of the system.
          */}
          <View style={styles.unitTabs}>
            {UNIT_TABS.map((unit) => {
              const active = unit === offsetUnit;
              return (
                <Pressable
                  key={unit}
                  style={[styles.unitTab, active && { backgroundColor: colors.surface, borderColor: colors.border }]}
                  onPress={() => changeUnit(unit)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text
                    style={[
                      styles.unitTabText,
                      { color: active ? colors.textPrimary : colors.textSecondary },
                    ]}
                  >
                    {UNIT_TAB_LABELS[unit]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.wheelRow}>
            {/*
              Values are strings because the SwiftUI wheel tags its rows with
              them, and hands back what it was tagged with — a numeric value
              would come back as its own string and never match an option.
            */}
            {/*
              The Mac has no wheels — UIKit throws the moment one reaches a
              window there, taking the app with it — so it picks the offset and
              the time from menus instead.
            */}
            {MAC ? (
              <MenuView
                actions={offsetOptions.map((option) => ({
                  id: String(option.offsetDays),
                  title: option.label,
                  state: option.offsetDays === customOffset ? ('on' as const) : undefined,
                }))}
                onPressAction={({ nativeEvent }) => setCustomOffset(Number(nativeEvent.event))}
              >
                <View style={styles.timeButton}>
                  <Text style={[styles.timeButtonText, { color: accent }]}>
                    {offsetOptions.find((option) => option.offsetDays === customOffset)?.label}
                  </Text>
                </View>
              </MenuView>
            ) : WEB ? (
              <View style={styles.stepper}>
                <Pressable
                  style={styles.stepButton}
                  onPress={() => setCustomOffset(offsetOptions[offsetIndex - 1].offsetDays)}
                  disabled={offsetIndex <= 0}
                  accessibilityRole="button"
                  accessibilityLabel="Closer to the due date"
                >
                  <Text style={[styles.stepText, { color: offsetIndex <= 0 ? colors.textTertiary : accent }]}>−</Text>
                </Pressable>
                <Text style={styles.stepValue}>{offsetOptions[offsetIndex].label}</Text>
                <Pressable
                  style={styles.stepButton}
                  onPress={() => setCustomOffset(offsetOptions[offsetIndex + 1].offsetDays)}
                  disabled={offsetIndex >= offsetOptions.length - 1}
                  accessibilityRole="button"
                  accessibilityLabel="Further before the due date"
                >
                  <Text
                    style={[
                      styles.stepText,
                      { color: offsetIndex >= offsetOptions.length - 1 ? colors.textTertiary : accent },
                    ]}
                  >
                    +
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Picker
                style={styles.offsetWheel}
                selectedValue={String(customOffset)}
                onValueChange={(value) => setCustomOffset(Number(value))}
              >
                {offsetOptions.map((option) => (
                  <Picker.Item
                    key={option.offsetDays}
                    label={option.label}
                    value={String(option.offsetDays)}
                    color={colors.textPrimary}
                  />
                ))}
              </Picker>
            )}

            {MAC ? (
              <MacTimeMenus value={customTime} onChange={setCustomTime} />
            ) : (
              INLINE_TIME && (
                <DateTimePicker
                  value={dateForTime(customTime)}
                  mode="time"
                  display="spinner"
                  accentColor={accent}
                  themeVariant={scheme}
                  onValueChange={(_, selected) => setCustomTime(timeFromDate(selected))}
                  style={styles.timeWheel}
                />
              )
            )}
          </View>

          {!INLINE_TIME && (
            <Pressable
              style={styles.timeButton}
              onPress={pickTime}
              accessibilityRole="button"
              accessibilityLabel={`Reminder time, ${formatTime24to12(customTime)}`}
            >
              <Text style={[styles.timeButtonText, { color: accent }]}>{formatTime24to12(customTime)}</Text>
            </Pressable>
          )}

          {/* The reminders already on the task live in the menu, not here, so
              this is the only thing that explains a greyed-out Add. */}
          {customExists && <Text style={styles.hint}>That reminder is already set.</Text>}
        </View>
      </Sheet>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  triggerFrame: {
    flexDirection: 'row',
  },
  sheetBody: {
    gap: 14,
    paddingTop: 4,
  },
  presets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  preset: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceMuted,
  },
  presetText: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    color: c.textPrimary,
  },
  sectionLabel: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    color: c.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 4,
  },
  unitTabs: {
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 2,
    padding: 2,
    borderRadius: 9,
    backgroundColor: c.surfaceMuted,
    borderWidth: 1,
    borderColor: c.divider,
  },
  unitTab: {
    minWidth: 96,
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  unitTabText: {
    fontFamily: fonts.sansMedium,
    fontSize: 14,
  },
  /**
   * Centred rather than filled. Each wheel hands its host width straight to the
   * selection capsule drawn behind the chosen rung, so a wheel stretched across
   * half the sheet gets a capsule to match — reaching far past the words it is
   * meant to be marking. Sized to their contents instead, the capsules stop
   * near the text, and the gap keeps the two from meeting in the middle and
   * reading as one doubled highlight around the hour.
   */
  wheelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: WHEEL_GAP,
    marginTop: 4,
  },
  /**
   * Both wheels need a height: the SwiftUI picker and the UIDatePicker size
   * themselves independently, and matching them is what keeps the two sets of
   * rows on the same lines rather than drifting apart. Tall enough for two
   * rungs either side of the selected one, which is what makes a wheel read as
   * a wheel rather than as a cramped list.
   */
  offsetWheel: {
    width: OFFSET_WHEEL_WIDTH,
    height: WHEEL_HEIGHT,
  },
  timeWheel: {
    width: TIME_WHEEL_WIDTH,
    height: WHEEL_HEIGHT,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    backgroundColor: c.surfaceMuted,
  },
  stepButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 18,
  },
  stepValue: {
    minWidth: 96,
    textAlign: 'center',
    fontFamily: fonts.sansSemiBold,
    fontSize: 16,
    color: c.textPrimary,
  },
  timeButton: {
    minHeight: 42,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: c.surfaceMuted,
  },
  timeButtonText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 17,
  },
  hint: {
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    color: c.textTertiary,
    textAlign: 'center',
  },
}));
