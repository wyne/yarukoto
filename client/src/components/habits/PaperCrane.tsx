import React, { useEffect, useId } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  Easing, SharedValue, useAnimatedProps, useAnimatedStyle, useDerivedValue,
  useReducedMotion, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { craneFrame } from './craneFold';
import { foldProgress, paperFor } from './cranes';

// The finished folds are small transparent prints. A whole month's mobile
// has just one image per day, without 31 sets of animated SVG paths.
const paper = {
  jade: [require('../../../assets/cranes/jade.png'), '#275648', '#73aa90', '#addabf', '#e0f2d7'],
  clay: [require('../../../assets/cranes/clay.png'), '#873b30', '#d27e5b', '#f3b587', '#ffedd3'],
  river: [require('../../../assets/cranes/river.png'), '#234363', '#6690a5', '#aacecf', '#e3f5e7'],
  iris: [require('../../../assets/cranes/iris.png'), '#3f3f69', '#8881aa', '#b8bbde', '#f3edf9'],
  rose: [require('../../../assets/cranes/rose.png'), '#713643', '#c36e6b', '#efada1', '#ffe8cc'],
  gold: [require('../../../assets/cranes/gold.png'), '#874414', '#cf8b2f', '#ffd477', '#fff3cc'],
} as const;

export function Crane({ date, size }: { date: string; size: number }) {
  return <Image accessible={false} source={paper[paperFor(date)][0]} style={{ width: size, height: size }} />;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
type Frame = ReturnType<typeof craneFrame>;

function Face({ frame, name, color }: { frame: SharedValue<Frame>; name: keyof Frame; color: string }) {
  const props = useAnimatedProps(() => ({ d: frame.value[name] ?? 'M0 0Z' }));
  return <AnimatedPath animatedProps={props} fill={color} stroke="#ffffff55" strokeWidth={1.4} />;
}

interface FoldProps {
  progress: SharedValue<number>;
  date: string;
  size: number;
}

export function FoldingCrane({ progress, date, size }: FoldProps) {
  const [, shadow, dark, mid, light] = paper[paperFor(date)];
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const frame = useDerivedValue(() => craneFrame(progress.value));
  const ink = useAnimatedStyle(() => ({ opacity: Math.min(1, (1 - progress.value) * 40) }));
  const print = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - (1 - progress.value) * 40) }));
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, ink]}>
        <Svg width={size} height={size} viewBox="-420 -420 840 840">
          <Defs>
            <LinearGradient id={id + 'wing'} x1="0" y1="1" x2="0.85" y2="0">
              <Stop offset="0" stopColor={dark} />
              <Stop offset="0.35" stopColor={mid} />
              <Stop offset="1" stopColor={light} />
            </LinearGradient>
            <LinearGradient id={id + 'fold'} x1="0" y1="0" x2="1" y2="0.4">
              <Stop offset="0" stopColor={light} />
              <Stop offset="1" stopColor={mid} />
            </LinearGradient>
          </Defs>
          <Face frame={frame} name="neck" color={shadow} />
          <Face frame={frame} name="rim" color={shadow} />
          <Face frame={frame} name="wing" color={'url(#' + id + 'wing)'} />
          <Face frame={frame} name="chest" color={mid} />
          <Face frame={frame} name="flap" color={'url(#' + id + 'fold)'} />
          <Face frame={frame} name="shade" color={shadow} />
          <Face frame={frame} name="light" color={'url(#' + id + 'fold)'} />
          <Face frame={frame} name="crown" color={light} />
          <Face frame={frame} name="seam" color={dark} />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, print]}>
        <Crane date={date} size={size} />
      </Animated.View>
    </View>
  );
}

export function DayFold({ date, done, total, size }: { date: string; done: number; total: number; size: number }) {
  const target = foldProgress(done, total);
  const progress = useSharedValue(target);
  const reduced = useReducedMotion();
  useEffect(() => {
    progress.value = reduced ? target : withDelay(180, withTiming(target, {
      duration: 580, easing: Easing.inOut(Easing.cubic),
    }));
  }, [progress, target, reduced]);
  return <FoldingCrane date={date} size={size} progress={progress} />;
}
