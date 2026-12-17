import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, G } from 'react-native-svg';
import { fonts } from '../../theme/typography';
import { useColors } from '../../theme/ThemeContext';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * The ring waits for the check-off's burst to clear before it fills, so a tap
 * plays as one movement after another rather than everything at once.
 */
const FILL_DELAY = 220;

export interface RingSegment {
  id: string;
  color: string;
  /** 0 to 1: how far the day is toward this habit's goal. */
  progress: number;
}

interface Props {
  segments: RingSegment[];
  size?: number;
  /** Shown in the middle. */
  label: string;
  caption?: string;
}

/**
 * The day as one ring, a segment per habit asked for today.
 *
 * Each segment fills in its habit's colour as the day's count rises, sweeping
 * round on the UI thread. When the last one closes, the ring swells once and
 * throws a halo outward — the perfect day — and settles.
 */
export default function DayRing({ segments, size = 150, label, caption }: Props) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const perfect = segments.length > 0 && segments.every((s) => s.progress >= 1);
  const pulse = useSharedValue(1);
  const halo = useSharedValue(0);
  const wasPerfect = useRef(perfect);

  useEffect(() => {
    if (perfect && !wasPerfect.current && !reduceMotion) {
      // After the last segment has filled, not while it is filling.
      pulse.value = withDelay(
        FILL_DELAY + 420,
        withSequence(
        withTiming(1.08, { duration: 160, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 6, stiffness: 180 })
        )
      );
      halo.value = 0;
      halo.value = withDelay(FILL_DELAY + 420, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
    }
    wasPerfect.current = perfect;
  }, [perfect, reduceMotion, pulse, halo]);

  const stroke = Math.round(size * 0.085);
  const r = (size - stroke) / 2 - 2;
  const circumference = 2 * Math.PI * r;
  const n = Math.max(1, segments.length);
  // A hairline gap between segments, none for a single habit.
  const gap = segments.length > 1 ? Math.min(6, circumference / n / 6) : 0;
  const span = circumference / n - gap;

  const ringStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: halo.value === 0 || halo.value === 1 ? 0 : interpolate(halo.value, [0, 0.2, 1], [0, 0.55, 0]),
    transform: [{ scale: interpolate(halo.value, [0, 1], [0.92, 1.28]) }],
  }));

  return (
    <View style={{ width: size, height: size }} accessibilityRole="progressbar" accessibilityLabel={`${label} ${caption ?? ''}`}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: size / 2, borderWidth: stroke / 2, borderColor: segments[0]?.color ?? colors.border },
          haloStyle,
        ]}
      />
      <Animated.View style={[StyleSheet.absoluteFill, ringStyle]}>
        <Svg width={size} height={size}>
          <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
            {segments.length === 0 ? (
              <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.chipBg} strokeWidth={stroke} fill="none" />
            ) : (
              segments.map((segment, i) => (
                <Segment
                  key={segment.id}
                  cx={size / 2}
                  r={r}
                  stroke={stroke}
                  span={span}
                  offset={i * (span + gap)}
                  circumference={circumference}
                  color={segment.color}
                  track={colors.chipBg}
                  progress={segment.progress}
                  reduceMotion={reduceMotion}
                />
              ))
            )}
          </G>
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Text style={[styles.label, { color: colors.textPrimary, fontSize: size * 0.2 }]}>{label}</Text>
          {!!caption && (
            <Text style={[styles.caption, { color: perfect ? segments[0]?.color : colors.textTertiary }]}>{caption}</Text>
          )}
        </View>
      </Animated.View>
    </View>
  );
}

function Segment({
  cx,
  r,
  stroke,
  span,
  offset,
  circumference,
  color,
  track,
  progress,
  reduceMotion,
}: {
  cx: number;
  r: number;
  stroke: number;
  span: number;
  offset: number;
  circumference: number;
  color: string;
  track: string;
  progress: number;
  reduceMotion: boolean;
}) {
  const fill = useSharedValue(progress);
  useEffect(() => {
    fill.value = withDelay(
      FILL_DELAY,
      withTiming(Math.min(1, progress), {
        duration: 520,
        easing: Easing.inOut(Easing.cubic),
        reduceMotion: reduceMotion ? ReduceMotion.Always : ReduceMotion.System,
      }),
      reduceMotion ? ReduceMotion.Always : ReduceMotion.System
    );
  }, [progress, reduceMotion, fill]);
  // Drawn as a dash that starts at this segment's offset round the circle.
  const animatedProps = useAnimatedProps(() => ({
    strokeDasharray: [Math.max(0.001, span * fill.value), circumference],
    // A zero-length dash still draws a speck on some renderers.
    strokeOpacity: fill.value < 0.005 ? 0 : 1,
  }));
  return (
    <>
      <Circle
        cx={cx}
        cy={cx}
        r={r}
        stroke={track}
        strokeWidth={stroke}
        fill="none"
        strokeDasharray={[span, circumference]}
        strokeDashoffset={-offset}
      />
      <AnimatedCircle
        cx={cx}
        cy={cx}
        r={r}
        stroke={color}
        strokeWidth={stroke}
        fill="none"
        strokeDashoffset={-offset}
        animatedProps={animatedProps}
      />
    </>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts.sansSemiBold },
  caption: { fontFamily: fonts.monoRegular, fontSize: 11, marginTop: 1 },
});
