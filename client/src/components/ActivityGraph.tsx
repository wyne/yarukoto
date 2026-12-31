import React, { useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, Platform, PointerEvent, Text, View } from 'react-native';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useColors } from '../theme/ThemeContext';
import { FINE_POINTER } from '../data/platform';
import { fromISODate } from '../data/dateUtils';
import { dayLabel } from '../data/activityItems';
import { ACTIVITY_FILTERS, ActivityDay, ActivityFilter } from '../data/activityFilter';
import { axisTop, dayTotal, describeCounts, graphSeries, sumDays } from '../data/activityGraph';
import Card from './Card';
import { eventColor } from './ActivityChanges';

const PLOT_HEIGHT = 96;
const SEGMENT_GAP = 1;
/** One change on a busy month's axis still has to show. */
const MIN_SEGMENT = 2;
const axisDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

interface Props {
  /** Oldest first, ending today. */
  days: ActivityDay[];
  /** The filter pills' selection. Their dots are the graph's legend. */
  filters: ReadonlySet<ActivityFilter>;
}

/**
 * Activity per day as stacked bars, one colour per filter pill. Pointing at a
 * day, or dragging a finger across, reads its counts out above the bars.
 */
export default function ActivityGraph({ days, filters }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const [picked, setPicked] = useState<string | null>(null);
  const width = useRef(0);

  const series = useMemo(() => graphSeries(filters), [filters]);
  const top = useMemo(() => axisTop(Math.max(...days.map((day) => dayTotal(day, series)))), [days, series]);
  const total = useMemo(() => sumDays(days), [days]);

  // A day picked before midnight may have left the window since.
  const pickedDay = days.find((day) => day.date === picked);
  const shown = pickedDay ?? total;
  const heading = pickedDay ? dayLabel(pickedDay.date) : `Last ${days.length} days`;

  const dayAt = (x: number) => {
    const i = width.current > 0 ? Math.floor((x / width.current) * days.length) : days.length - 1;
    return days[Math.max(0, Math.min(days.length - 1, i))].date;
  };
  const pickAt = (x: number) => setPicked(dayAt(x));
  // A pointer lets go of a day by leaving; a finger does it by tapping the day again.
  const touchAt = (x: number) => {
    const date = dayAt(x);
    setPicked((current) => (!FINE_POINTER && current === date ? null : date));
  };
  const step = (by: number) => {
    const at = pickedDay ? days.indexOf(pickedDay) + by : days.length - 1;
    setPicked(days[Math.max(0, Math.min(days.length - 1, at))].date);
  };

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.heading}>{heading}</Text>
        <View style={styles.counts}>
          {ACTIVITY_FILTERS.filter(({ id }) => series.includes(id)).map(({ id, label }) => (
            <View key={id} style={styles.count} accessible accessibilityLabel={`${shown[id]} ${label.toLowerCase()}`}>
              <View style={[styles.dot, { backgroundColor: eventColor(id, colors) }]} />
              <Text style={styles.countText}>{shown[id].toLocaleString()}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={styles.body}>
        <View style={styles.ticks}>
          {[top, top / 2, 0].map((tick) => (
            <Text key={tick} style={styles.axis}>
              {tick.toLocaleString()}
            </Text>
          ))}
        </View>
        <View style={styles.chart}>
          <View
            testID="activity-graph"
            style={styles.plot}
            onLayout={(e: LayoutChangeEvent) => {
              width.current = e.nativeEvent.layout.width;
            }}
            accessible
            accessibilityRole={Platform.OS === 'web' ? 'image' : 'adjustable'}
            accessibilityLabel={`Activity graph. ${heading}: ${describeCounts(shown, series) || 'no activity'}`}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === 'increment' ? 1 : -1)}
            // Claimed on touch and given up when asked, so a sideways drag reads
            // across the days while an upward one still scrolls the list.
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e: GestureResponderEvent) => touchAt(e.nativeEvent.locationX)}
            onResponderMove={(e: GestureResponderEvent) => pickAt(e.nativeEvent.locationX)}
            onResponderTerminationRequest={() => true}
            onPointerMove={FINE_POINTER ? (e: PointerEvent) => pickAt(e.nativeEvent.offsetX) : undefined}
            onPointerLeave={FINE_POINTER ? () => setPicked(null) : undefined}
          >
            <View pointerEvents="none" style={[styles.gridline, { top: 0 }]} />
            <View pointerEvents="none" style={[styles.gridline, { top: PLOT_HEIGHT / 2 }]} />
            <View pointerEvents="none" style={[styles.gridline, styles.baseline]} />
            <View pointerEvents="none" style={styles.bars}>
              {days.map((day) => {
                const present = series.filter((filter) => day[filter] > 0);
                return (
                  <View key={day.date} style={[styles.slot, day.date === pickedDay?.date && styles.slotPicked]}>
                    <View style={styles.bar}>
                      {present.map((filter, i) => (
                        <View
                          key={filter}
                          style={[
                            i === present.length - 1 && styles.cap,
                            i > 0 && { marginBottom: SEGMENT_GAP },
                            {
                              height: Math.max(MIN_SEGMENT, (day[filter] / top) * PLOT_HEIGHT - (i > 0 ? SEGMENT_GAP : 0)),
                              backgroundColor: eventColor(filter, colors),
                            },
                          ]}
                        />
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
          <View style={styles.dates}>
            <Text style={styles.axis}>{axisDate.format(fromISODate(days[0].date))}</Text>
            <Text style={styles.axis}>{axisDate.format(fromISODate(days[Math.floor(days.length / 2)].date))}</Text>
            <Text style={styles.axis}>Today</Text>
          </View>
        </View>
      </View>
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  card: { marginHorizontal: 12, marginBottom: 16, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 10 },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 2,
    marginBottom: 14,
  },
  heading: { fontFamily: fonts.sansSemiBold, fontSize: 14, color: c.textPrimary },
  counts: { flexDirection: 'row', gap: 12 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  countText: { fontFamily: fonts.monoRegular, fontSize: 12.5, color: c.textSecondary },
  body: { flexDirection: 'row', gap: 8 },
  // Half a line taller than the plot at each end, so each number centres on its line.
  ticks: { height: PLOT_HEIGHT + 14, marginTop: -7, justifyContent: 'space-between', alignItems: 'flex-end', minWidth: 14 },
  axis: { fontFamily: fonts.monoRegular, fontSize: 10.5, lineHeight: 14, color: c.textTertiary },
  chart: { flex: 1, minWidth: 0 },
  plot: { height: PLOT_HEIGHT },
  gridline: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: c.divider },
  baseline: { bottom: 0, backgroundColor: c.dividerStrong },
  bars: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' },
  slot: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 1.5, borderRadius: 3 },
  slotPicked: { backgroundColor: c.heldRowBg },
  bar: { width: '100%', maxWidth: 16, flexDirection: 'column-reverse' },
  cap: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  dates: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
}));
