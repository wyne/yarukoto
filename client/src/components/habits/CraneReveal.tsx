import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing, interpolate, SharedValue, useAnimatedStyle, useSharedValue,
  withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import Pressable from '../HoverPressable';
import { FoldingCrane } from './PaperCrane';

export const FOLD_MS = 2700;

interface Props {
  date: string;
  width: number;
  height: number;
  reduced: boolean;
  progress: SharedValue<number>;
  onDip: () => void;
}

export default function CraneReveal({ date, width, height, reduced, progress, onDip }: Props) {
  const size = Math.min(width * 0.79, height * 0.81);
  const dip = useSharedValue(0);
  const wave = useSharedValue(0);
  const runWave = () => withTiming(1, { duration: 960, easing: Easing.out(Easing.quad) });

  useEffect(() => {
    if (!reduced) wave.value = withDelay(FOLD_MS - 120, runWave());
  }, [reduced, wave]);

  const touch = () => {
    if (reduced || progress.value < 1) return;
    dip.value = withSequence(withTiming(1, { duration: 155 }), withSpring(0, { damping: 9, stiffness: 110 }));
    wave.value = 0;
    wave.value = withDelay(130, runWave());
    onDip();
  };
  const flight = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      opacity: Math.min(1, p * 10),
      transform: [
        { translateY: interpolate(p, [0, 0.18, 0.6, 0.87, 1], [72, 0, -9, 5, 0]) + dip.value * size * 0.08 },
        { scale: interpolate(p, [0, 0.15, 0.56, 0.92, 1], [0.14, 0.78, 0.83, 1.035, 1]) },
        { rotate: -dip.value * 0.045 + 'rad' },
      ],
    };
  });
  const ripple = useAnimatedStyle(() => ({
    opacity: Math.sin(Math.PI * wave.value) * 0.85,
    transform: [{ scale: 0.18 + wave.value }],
  }));
  return (
    <View style={[styles.stage, { height }]}>
      <View style={{ position: 'absolute', left: width / 2 - size * 0.077, top: height / 2 + size * 0.46 }}>
        <View style={styles.shadow} />
        <Animated.View style={[styles.ripple, ripple]} />
      </View>
      <Pressable onPress={touch} disabled={reduced} accessibilityLabel="Dip the crane in the water" accessibilityRole="button">
        <Animated.View style={flight}>
          <FoldingCrane date={date} size={size} progress={progress} />
        </Animated.View>
      </Pressable>
      {!reduced && Array.from({ length: 16 }, (_, i) => <Fleck key={i} i={i} radius={size / 2} wave={wave} />)}
    </View>
  );
}

function Fleck({ i, radius, wave }: { i: number; radius: number; wave: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const p = wave.value;
    const angle = i * Math.PI / 8 + 0.16;
    const r = radius * (0.35 + p * (0.6 + (i % 4) * 0.14));
    return {
      opacity: Math.sin(p * Math.PI),
      transform: [
        { translateX: Math.cos(angle) * r }, { translateY: Math.sin(angle) * r + p * p * 20 },
        { rotate: angle + p * 4 + 'rad' }, { scaleX: Math.cos(6 * p + i) },
      ],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.fleck, style]} />;
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center' },
  shadow: { width: 70, height: 4, marginLeft: -35, borderRadius: '50%', backgroundColor: '#19372a18' },
  ripple: { position: 'absolute', top: -8, left: -71, width: 142, height: 20, borderRadius: '50%', borderWidth: 1, borderColor: '#d5ab5d' },
  fleck: { position: 'absolute', width: 4, height: 7, borderRadius: 1, backgroundColor: '#e8b85e' },
});
