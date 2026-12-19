import React, { useMemo } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Animated, { ZoomIn, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { fromISODate } from '../../data/dateUtils';
import Pressable from '../HoverPressable';
import { Crane } from './PaperCrane';

const FULL_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });

interface Props {
  dates: string[];
  selected: string;
  onSelect: (date: string) => void;
  width: number;
  height: number;
}

/** A bead and a thread for each perfect day. The chosen crane hangs in the centre. */
export default function CraneMobile({ dates, selected, onSelect, width, height }: Props) {
  const columns = dates.length > 12 ? 5 : dates.length > 1 ? 3 : 1;
  const middle = Math.floor(columns / 2);
  const strands: string[][] = Array.from({ length: columns }, () => []);
  // Fill the outer threads first, keeping room for the selected crane.
  const order = columns === 5 ? [0, 4, 1, 3, 2] : [0, 2, 1];
  const last = dates[dates.length - 1];
  dates.slice(0, -1).forEach((date, i) => {
    strands[order[i % columns]].push(date === selected ? last : date);
  });
  strands[middle].push(selected);
  const spacing = width / columns;
  const large = columns === 1 ? Math.min(252, width * 0.7) : Math.min(168, spacing * 1.25, height * 0.45);
  const reduced = useReducedMotion();
  return (
    <View style={{ width, height, flexDirection: 'row' }}>
      {strands.map((items, i) => (
        <Thread
          key={i}
          height={height}
          width={spacing}
          offset={i === middle ? 0 : i % 2 ? 28 : 12}
        >
          {items.map((date, k) => {
            const active = date === selected;
            const room = height - 36 - (i === middle ? large : 0);
            const gap = room / Math.max(1, items.length - (i === middle ? 1 : 0));
            const size = active ? large : Math.min(74, spacing * 0.8, gap);
            const center = active ? height - large / 2 - 14 : gap * (k + 0.5);
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityLabel={FULL_DATE.format(fromISODate(date))}
                accessibilityState={{ selected: active }}
                onPress={() => onSelect(date)}
                style={({ pressed }) => ({
                  position: 'absolute', top: center - Math.max(44, size) / 2, height: Math.max(44, size),
                  width: spacing, alignItems: 'center', justifyContent: 'center',
                  transform: [{ scale: pressed ? 0.91 : 1 }, { rotate: active ? '0deg' : k % 2 ? '4deg' : '-5deg' }],
                })}
              >
                <Animated.View entering={active && !reduced ? ZoomIn.springify().damping(15) : undefined}>
                  <Crane date={date} size={size} />
                </Animated.View>
              </Pressable>
            );
          })}
        </Thread>
      ))}
    </View>
  );
}

function Thread({ width, height, offset, children }: {
  width: number; height: number; offset: number; children: React.ReactNode;
}) {
  const angle = useSharedValue(0);
  const reduced = useReducedMotion();
  const pan = useMemo(() => {
    const release = () => {
      angle.value = withSpring(0, { stiffness: 72, damping: 5 });
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => !reduced && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy),
      onPanResponderMove: (_, { dx }) => { angle.value = Math.max(-0.16, Math.min(0.16, -dx / height)); },
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  }, [height, angle, reduced]);
  const swing = useAnimatedStyle(() => ({ transform: [{ rotate: angle.value + 'rad' }] }));
  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.thread, { width, height: height - offset, marginTop: offset }, swing]}
    >
      {React.Children.count(children) > 0 && (
        <>
          <View style={styles.line} />
          <View style={styles.bead} />
          {children}
          <View style={styles.charm} />
        </>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  thread: { alignItems: 'center', transformOrigin: 'top' },
  line: { position: 'absolute', top: 0, bottom: 8, width: 1, backgroundColor: '#ffdf9e99' },
  bead: { position: 'absolute', width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#f6cb85' },
  charm: { position: 'absolute', bottom: 3, width: 6, height: 6, backgroundColor: '#ffda8b', transform: [{ rotate: '45deg' }] },
});
