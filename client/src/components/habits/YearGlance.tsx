import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import NativeMenu from '../NativeMenu';
import { IconChevronDown } from '../../icons/Icons';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { fromISODate } from '../../data/dateUtils';
import type { Habit } from '../../data/types';
import { CheckInIndex, daySummary, habitDayState, shiftDate, weekStart } from '@yarukoto/domain/habits';

/** A year of weeks, plus the one under way. */
const WEEKS = 53;
/** The widest a day gets. Past this the year reads as a grid of buttons rather than one picture. */
const MAX_PITCH = 15;
const LABEL_W = 26;
const MONTH = new Intl.DateTimeFormat(undefined, { month: 'short' });
const ROW_LABELS: Record<number, string> = { 0: 'Mon', 2: 'Wed', 4: 'Fri' };

/**
 * How full a day was, 0 to 4, or `rest` for a day nothing was asked, or
 * `empty` before there were habits or after today.
 */
type Level = 0 | 1 | 2 | 3 | 4 | 'rest' | 'empty';

interface Props {
  habits: Habit[];
  index: CheckInIndex;
  today: string;
}

/**
 * The past year as one picture: a square per day, darker the more of that
 * day's habits were kept. All habits together, or one at a time.
 *
 * It is a record rather than a score — a missed week shows as a pale gap and
 * stays one — which is what makes it worth looking at. A rest day for a
 * habit (not scheduled, or covered by an earlier check-in) is drawn apart
 * from a missed one, so a three-times-a-week habit doesn't read as patchy.
 */
export default function YearGlance({ habits, index, today }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const accent = useAccent();
  const [width, setWidth] = useState(0);
  const [habitId, setHabitId] = useState<string>('all');
  const habit = habits.find((h) => h.id === habitId) ?? null;
  const color = habit?.color ?? accent;

  const first = shiftDate(weekStart(today), -(WEEKS - 1) * 7);
  const { levels, kept, perfect } = useMemo(() => {
    const out: Level[] = [];
    let kept = 0;
    let perfect = 0;
    for (let i = 0; i < WEEKS * 7; i++) {
      const date = shiftDate(first, i);
      if (date > today) {
        out.push('empty');
        continue;
      }
      if (habit) {
        const state = habitDayState(index, habit, date, today);
        if (state === 'done') kept++;
        out.push(
          state === 'done'
            ? 4
            : state === 'partial'
              ? 2
              : state === 'none'
                ? 'empty'
                : state === 'off' || state === 'covered' || state === 'open'
                  ? 'rest'
                  : 0
        );
        continue;
      }
      const s = daySummary(index, habits, date);
      kept += s.done;
      if (s.perfect) perfect++;
      if (s.asked.length === 0) {
        out.push(habits.some((h) => h.startDate <= date) ? 'rest' : 'empty');
      } else {
        out.push(s.done === 0 ? 0 : s.perfect ? 4 : (Math.min(3, Math.ceil((s.done / s.asked.length) * 3)) as Level));
      }
    }
    return { levels: out, kept, perfect };
  }, [first, today, habit, habits, index]);

  // Day names only where a row is tall enough to carry one.
  const labelW = width && (width - LABEL_W) / WEEKS >= 11 ? LABEL_W : 0;
  const pitch = width ? Math.min(MAX_PITCH, (width - labelW) / WEEKS) : 0;
  const cell = pitch * 0.8;
  const radius = Math.max(1, cell * 0.2);
  const fills: Record<string, string> = {
    0: colors.chipBg,
    1: `${color}40`,
    2: `${color}75`,
    3: `${color}B0`,
    4: color,
    rest: colors.surfaceMuted,
  };

  // One path per shade rather than a shape per day: hundreds of native views
  // would cost more to keep on screen than the picture is worth.
  const paths = useMemo(() => {
    if (!pitch) return null;
    const by: Record<string, string> = {};
    let todayBox = '';
    levels.forEach((level, i) => {
      if (level === 'empty') return;
      const x = labelW + Math.floor(i / 7) * pitch;
      const y = (i % 7) * pitch;
      const r = radius;
      const w = cell;
      const d = `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${w - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
      by[level] = (by[level] ?? '') + d;
      if (shiftDate(first, i) === today) todayBox = d;
    });
    return { by, todayBox };
  }, [levels, pitch, cell, radius, first, today, labelW]);

  // A month's name over the first week that starts in it.
  const months = useMemo(() => {
    const out: { x: number; label: string }[] = [];
    let last = '';
    for (let w = 0; w < WEEKS; w++) {
      const date = shiftDate(first, w * 7);
      const month = date.slice(0, 7);
      if (month !== last && (w > 0 || date.slice(8) <= '07')) out.push({ x: labelW + w * pitch, label: MONTH.format(fromISODate(date)) });
      last = month;
    }
    // Two labels too close together would overlap; the later one wins.
    // The last label keeps clear of the right edge.
    return out.filter((m, i) => (i === out.length - 1 ? m.x + 24 <= labelW + WEEKS * pitch : out[i + 1].x - m.x >= 26));
  }, [first, pitch, labelW]);

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.floor(e.nativeEvent.layout.width));
  const height = pitch * 7;
  const summary = habit
    ? `${kept.toLocaleString()} ${kept === 1 ? 'day' : 'days'} kept`
    : `${kept.toLocaleString()} check-ins · ${perfect.toLocaleString()} perfect ${perfect === 1 ? 'day' : 'days'}`;

  return (
    <View accessibilityLabel={`The past year, ${habit ? habit.name : 'all habits'}: ${summary}`}>
      <View style={styles.head}>
        <Text style={styles.title}>Past year</Text>
        <Text style={styles.summary}>{summary}</Text>
      </View>
      <View onLayout={onLayout} style={{ height: height ? height + 16 : 120 }}>
        {!!pitch && (
          <>
            <View style={styles.monthRow}>
              {months.map((m) => (
                <Text key={m.x} style={[styles.axis, { position: 'absolute', left: m.x }]}>
                  {m.label}
                </Text>
              ))}
            </View>
            <View>
              {!!labelW &&
                Object.entries(ROW_LABELS).map(([row, label]) => (
                <Text key={row} style={[styles.axis, { position: 'absolute', left: 0, top: Number(row) * pitch + cell / 2 - 7 }]}>
                  {label}
                </Text>
              ))}
              <Svg width={labelW + WEEKS * pitch} height={height}>
                {paths &&
                  Object.entries(paths.by).map(([level, d]) => <Path key={level} d={d} fill={fills[level]} />)}
                {!!paths?.todayBox && <Path d={paths.todayBox} fill="none" stroke={colors.textPrimary} strokeWidth={1.5} />}
              </Svg>
            </View>
          </>
        )}
      </View>
      <View style={styles.foot}>
        <Text style={styles.axis}>less</Text>
        {[0, 1, 2, 3, 4].map((l) => (
          <View key={l} style={[styles.key, { backgroundColor: fills[l] }]} />
        ))}
        <Text style={styles.axis}>more</Text>
        <View style={styles.spacer} />
        <NativeMenu
          actions={[
            { id: 'all', title: 'All habits', state: habitId === 'all' ? 'on' : 'off' },
            ...habits.map((h) => ({ id: h.id, title: h.name, state: h.id === habitId ? ('on' as const) : ('off' as const) })),
          ]}
          onPressAction={({ nativeEvent }) => setHabitId(nativeEvent.event)}
        >
          <View style={styles.picker}>
            <Text style={styles.pickerText} numberOfLines={1}>
              {habit?.name ?? 'All habits'}
            </Text>
            <IconChevronDown size={10} color={colors.textSecondary} />
          </View>
        </NativeMenu>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 10, flexWrap: 'wrap' },
  title: { fontFamily: fonts.sansSemiBold, fontSize: 16, color: c.textPrimary },
  summary: { fontFamily: fonts.monoRegular, fontSize: 12, color: c.textTertiary },
  monthRow: { height: 16 },
  axis: { fontFamily: fonts.monoRegular, fontSize: 10, color: c.textTertiary },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10 },
  key: { width: 10, height: 10, borderRadius: 2 },
  spacer: { flex: 1 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 6, maxWidth: 180 },
  pickerText: { fontFamily: fonts.monoRegular, fontSize: 11, color: c.textSecondary },
}));
