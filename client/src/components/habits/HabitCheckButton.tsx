import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import Pressable from '../HoverPressable';
import { fonts } from '../../theme/typography';
import { useColors } from '../../theme/ThemeContext';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Paper scraps thrown out by a check-off. Few enough to stay cheap on the UI thread. */
const SCRAPS = 14;

interface Props {
  color: string;
  /** Today's count and the count that makes the day. */
  count: number;
  goal: number;
  size?: number;
  /** A late interval habit: the empty ring is drawn in the warning colour. */
  late?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  label: string;
}

/**
 * The habit's day, as one button: an empty ring, a ring filling toward a count,
 * or a filled disc with a check.
 *
 * Everything moves on the UI thread. A check-off springs the disc in from the
 * centre, pops the check in, and throws paper scraps in the habit's colour; an
 * undo runs the same way backwards without the scraps. The burst is what makes
 * the tap worth doing again tomorrow, so it is kept short — under half a
 * second — and skipped when the system asks for reduced motion.
 */
export default function HabitCheckButton({ color, count, goal, size = 38, late, onPress, onLongPress, label }: Props) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const done = count >= goal;
  const fraction = Math.min(1, count / goal);

  const fill = useSharedValue(done ? 1 : 0);
  const ring = useSharedValue(fraction);
  const press = useSharedValue(1);
  const burst = useSharedValue(0);
  /** The count this button has already animated toward, so the prop's arrival doesn't replay it. */
  const shown = useRef(count);

  const animateTo = (next: number) => {
    shown.current = next;
    const nowDone = next >= goal;
    const motion = reduceMotion ? ReduceMotion.Always : ReduceMotion.System;
    ring.value = withTiming(Math.min(1, next / goal), { duration: 320, easing: Easing.out(Easing.cubic), reduceMotion: motion });
    if (nowDone) {
      fill.value = withSpring(1, { damping: 11, stiffness: 220, mass: 0.7, reduceMotion: motion });
      press.value = withSequence(
        withTiming(0.86, { duration: 70, reduceMotion: motion }),
        withSpring(1, { damping: 7, stiffness: 260, reduceMotion: motion })
      );
      if (!reduceMotion) {
        burst.value = 0;
        burst.value = withTiming(1, { duration: 620, easing: Easing.out(Easing.quad) });
      }
    } else {
      fill.value = withTiming(0, { duration: 180, reduceMotion: motion });
      if (next > 0) {
        // A step toward a count: a smaller nudge than the full check.
        press.value = withSequence(
          withTiming(0.92, { duration: 60, reduceMotion: motion }),
          withSpring(1, { damping: 9, stiffness: 300, reduceMotion: motion })
        );
      }
    }
  };

  // A change that came from somewhere else — a sync, the detail pane — still
  // animates; one this button started on its own press has already begun.
  useEffect(() => {
    if (count !== shown.current) animateTo(count);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  // The animation starts on the press itself, on the UI thread, before the
  // screen re-renders with the new count — so however long that render takes,
  // it never holds up the first frames of the check-off.
  const handlePress = () => {
    animateTo(count >= goal ? 0 : count + 1);
    onPress();
  };

  const stroke = Math.max(2, size / 16);
  const r = size / 2 - stroke / 2;
  const circumference = 2 * Math.PI * r;

  const buttonStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const discStyle = useAnimatedStyle(() => ({
    opacity: fill.value > 0.01 ? 1 : 0,
    transform: [{ scale: interpolate(fill.value, [0, 1], [0.2, 1]) }],
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - ring.value),
  }));
  // The check pops in on transform and opacity alone, which the UI thread
  // applies directly rather than through a re-layout of the SVG.
  const checkStyle = useAnimatedStyle(() => ({
    opacity: interpolate(fill.value, [0.3, 0.7], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(fill.value, [0.3, 1], [0.5, 1], 'clamp') }, { rotate: `${interpolate(fill.value, [0.3, 1], [-14, 0], 'clamp')}deg` }],
  }));

  return (
    <Pressable
      onPress={handlePress}
      onLongPress={onLongPress}
      hitSlop={8}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={label}
      style={{ width: size, height: size }}
    >
      <Burst progress={burst} color={color} size={size} />
      <Animated.View style={[{ width: size, height: size }, buttonStyle]}>
        <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={late ? colors.priorityHigh : goal > 1 ? colors.border : color}
            strokeWidth={stroke}
            fill="none"
          />
          {goal > 1 && (
            <AnimatedCircle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={color}
              strokeWidth={stroke}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              animatedProps={ringProps}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          )}
        </Svg>
        <Animated.View
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2, backgroundColor: color }, discStyle]}
        >
          <Animated.View style={checkStyle}>
            <Svg width={size} height={size} viewBox="0 0 24 24">
              <Path
                d="M7 12.4l3.3 3.3L17.2 8.6"
                stroke="#fff"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </Svg>
          </Animated.View>
        </Animated.View>
        {goal > 1 && !done && (
          <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
            <Text style={[styles.count, { color, fontSize: Math.max(10, size * 0.3) }]}>{count}</Text>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Scraps of paper flung outward from the button.
 *
 * Their angles, distances and shapes are fixed per index rather than random,
 * so every check-off throws the same pleasing spread and the render stays pure.
 */
function Burst({ progress, color, size }: { progress: SharedValue<number>; color: string; size: number }) {
  const scraps = useMemo(
    () =>
      Array.from({ length: SCRAPS }, (_, i) => {
        const angle = (i / SCRAPS) * Math.PI * 2 + (i % 2 ? 0.18 : -0.12);
        return {
          dx: Math.cos(angle),
          dy: Math.sin(angle),
          reach: size * (0.95 + (i % 3) * 0.22),
          spin: (i % 2 ? 1 : -1) * (160 + (i % 4) * 70),
          w: 4 + (i % 3) * 2,
          h: 3 + (i % 2) * 3,
          // Every third scrap a lighter fold of the same paper.
          light: i % 3 === 0,
        };
      }),
    [size]
  );
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { overflow: 'visible' }]}>
      {scraps.map((s, i) => (
        <Scrap key={i} progress={progress} color={color} {...s} />
      ))}
    </View>
  );
}

function Scrap({
  progress,
  color,
  dx,
  dy,
  reach,
  spin,
  w,
  h,
  light,
}: {
  progress: SharedValue<number>;
  color: string;
  dx: number;
  dy: number;
  reach: number;
  spin: number;
  w: number;
  h: number;
  light: boolean;
}) {
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const out = interpolate(p, [0, 1], [0.35, 1]) * reach;
    return {
      opacity: p === 0 || p === 1 ? 0 : interpolate(p, [0, 0.15, 0.7, 1], [0, 1, 0.9, 0]),
      transform: [
        { translateX: dx * out },
        // A little gravity: scraps arc down as they slow.
        { translateY: dy * out + p * p * 10 },
        { rotate: `${spin * p}deg` },
        { scale: interpolate(p, [0, 0.2, 1], [0.4, 1.1, 0.6]) },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        { position: 'absolute', width: w, height: h, borderRadius: 1, backgroundColor: color, opacity: 0 },
        light && { backgroundColor: `${color}88` },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  count: { fontFamily: fonts.monoMedium },
});
