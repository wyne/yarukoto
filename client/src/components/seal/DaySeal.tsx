import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing, Extrapolation, SharedValue, interpolate, useAnimatedProps, useAnimatedStyle,
  useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { toISODate } from '../../data/dateUtils';
import { hapticCelebrate } from '../../data/haptics';
import { loadSealedDays, saveSealedDays } from '../../data/storage';
import type { Task } from '../../data/types';
import { useColors } from '../../theme/ThemeContext';
import { fonts } from '../../theme/typography';
import { lastFinished, sealWeek, withToday } from './sealDays';

// A print, as the cranes are: the ink's grain and the cut-out 済 come from the
// file, and the cut-outs let the page through in either theme.
const HANKO = require('../../../assets/seal/hanko.png');
const VERMILION = '#C8372D';

/** The ceremony, start to settle. Each beat reads its own slice of it. */
const CEREMONY_MS = 2600;
const at = (ms: number) => ms / CEREMONY_MS;
/** When the seal meets the page, for the haptic. */
const IMPACT_MS = 1620;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * The seal for a one-day Agenda, or undefined while there is nothing to seal.
 *
 * The day is sealed once nothing due by today is open and something was
 * finished. The ceremony plays only when the task finished last was open a
 * moment ago on this screen, so coming back to a sealed day shows the seal
 * already stamped rather than replaying it.
 */
export function useDaySeal(enabled: boolean, open: readonly Task[], done: readonly Task[], now: Date) {
  const today = toISODate(now);
  const sealed = enabled && open.length === 0 && done.length > 0;
  const last = useMemo(() => lastFinished(done), [done]);

  const [days, setDays] = useState(loadSealedDays);
  useEffect(() => {
    if (!enabled) return;
    setDays((current) => {
      const next = withToday(current, today, sealed);
      if (next.length === current.length && next.every((d, i) => d === current[i])) return current;
      saveSealedDays(next);
      return next;
    });
  }, [enabled, sealed, today]);

  // Read during the render, so the first frame of a fresh seal is already the
  // start of the ceremony rather than the stamped seal for a frame.
  const wasOpen = useRef<{ day: string; ids: Set<string> }>({ day: today, ids: new Set() });
  const ceremony = useRef<string | null>(null);
  if (!sealed) ceremony.current = null;
  else if (last && wasOpen.current.day === today && wasOpen.current.ids.has(last.id)) ceremony.current = last.id;
  useEffect(() => {
    wasOpen.current = { day: today, ids: new Set(enabled ? open.map((t) => t.id) : []) };
  }, [enabled, open, today]);

  const week = useMemo(() => sealWeek(days, today), [days, today]);
  if (!sealed || !last) return undefined;
  return (
    <DaySeal
      key={last.id}
      last={last}
      count={done.length}
      week={week}
      animate={ceremony.current === last.id}
    />
  );
}

interface Props {
  last: Task;
  count: number;
  week: ReturnType<typeof sealWeek>;
  animate: boolean;
}

function finishedAt(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours() % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}

export function DaySeal({ last, count, week, animate }: Props) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const play = animate && !reduced;
  const t = useSharedValue(play ? 0 : 1);

  useEffect(() => {
    if (!animate) return;
    // The stamp lands with a tap either way; only the motion is held back.
    const timer = setTimeout(hapticCelebrate, reduced ? 0 : IMPACT_MS);
    if (!reduced) {
      t.value = 0;
      t.value = withTiming(1, { duration: CEREMONY_MS, easing: Easing.linear });
    } else {
      t.value = 1;
    }
    return () => clearTimeout(timer);
  }, [animate, reduced, t]);

  const time = last.completedAt ? finishedAt(last.completedAt) : '';
  const caption = `${count} of ${count}${time ? ` · finished ${time}` : ''}`;

  const line = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [at(1050), at(1450)], [1, 0.38], Extrapolation.CLAMP),
  }));
  const stamp = useAnimatedStyle(() => {
    const p = t.value;
    return {
      opacity: interpolate(p, [at(1320), at(1500)], [0, 1], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(p, [at(1320), at(IMPACT_MS), at(1760)], [1.9, 0.96, 1], Extrapolation.CLAMP) },
        { rotate: interpolate(p, [at(1320), at(IMPACT_MS), at(1760)], [-14, -5, -6], Extrapolation.CLAMP) + 'deg' },
      ],
    };
  });
  const bleed = useAnimatedStyle(() => {
    const p = t.value;
    return {
      opacity: interpolate(p, [at(1580), at(1700), at(2300)], [0, 0.32, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(p, [at(1580), at(2300)], [0.8, 1.7], Extrapolation.CLAMP) }],
    };
  });
  const rise = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [at(1800), at(2350)], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(t.value, [at(1800), at(2350)], [12, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={`Today is sealed. ${caption}.`}
    >
      <Animated.View style={[styles.line, line]}>
        <Enso t={t} ink={colors.textPrimary} rim={colors.ringNone} />
        <StruckTitle t={t} title={last.title} ink={colors.textPrimary} color={colors.textPrimary} />
      </Animated.View>

      <View style={styles.stage}>
        <Animated.View pointerEvents="none" style={[styles.bleed, bleed]} />
        <Animated.View style={stamp}>
          <Image accessible={false} source={HANKO} style={styles.hanko} />
        </Animated.View>
      </View>

      <Animated.View style={[styles.words, rise]}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>Today is sealed.</Text>
        <Text style={[styles.caption, { color: colors.textSecondary }]}>{caption.toUpperCase()}</Text>
      </Animated.View>

      <SealWeek week={week} t={t} />
    </View>
  );
}

/** A brush circle drawn round the last checkbox, left a little open as a brush leaves it. */
function Enso({ t, ink, rim }: { t: SharedValue<number>; ink: string; rim: string }) {
  const sweep = useAnimatedProps(() => ({
    strokeDashoffset: interpolate(t.value, [0, at(560)], [64, 10], Extrapolation.CLAMP),
  }));
  // A drier second pass, thinner and a beat behind, so the circle reads as a brush.
  const dry = useAnimatedProps(() => ({
    strokeDashoffset: interpolate(t.value, [at(80), at(620)], [70, 14], Extrapolation.CLAMP),
  }));
  return (
    <Svg width={26} height={26} viewBox="-2 -2 26 26">
      <Circle cx={11} cy={11} r={10} fill="none" stroke={rim} strokeWidth={1.6} />
      <G rotation={-70} origin="11, 11">
        <AnimatedCircle
          animatedProps={sweep}
          cx={11} cy={11} r={9.5} fill="none" stroke={ink} strokeWidth={2.6}
          strokeLinecap="round" strokeDasharray={[64, 64]}
        />
        <AnimatedCircle
          animatedProps={dry}
          cx={11.4} cy={10.6} r={10.6} fill="none" stroke={ink} strokeOpacity={0.45} strokeWidth={0.9}
          strokeLinecap="round" strokeDasharray={[70, 70]}
        />
      </G>
    </Svg>
  );
}

function StruckTitle({ t, title, ink, color }: { t: SharedValue<number>; title: string; ink: string; color: string }) {
  const [width, setWidth] = useState(0);
  const w = Math.max(24, width + 8);
  const length = w * 1.1;
  const strike = useAnimatedProps(() => ({
    strokeDashoffset: interpolate(t.value, [at(520), at(1020)], [length, 0], Extrapolation.CLAMP),
  }));
  return (
    <View style={styles.titleBox}>
      <Text
        numberOfLines={1}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={[styles.title, { color }]}
      >
        {title}
      </Text>
      {width > 0 && (
        <Svg width={w} height={14} style={styles.strike} pointerEvents="none">
          <AnimatedPath
            animatedProps={strike}
            d={`M2 9 C${w * 0.23} 5 ${w * 0.54} 8 ${w - 2} 4`}
            stroke={ink} strokeWidth={2.4} fill="none" strokeLinecap="round"
            strokeDasharray={[length]}
          />
        </Svg>
      )}
    </View>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** This week's sealed days, Monday first like the habits week. */
export function SealWeek({ week, t }: { week: ReturnType<typeof sealWeek>; t: SharedValue<number> }) {
  const colors = useColors();
  // Today's square takes its seal after the big one has landed, not before.
  const arrive = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [at(2050), at(2300)], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(t.value, [at(2050), at(2300)], [1.5, 1], Extrapolation.CLAMP) }],
  }));
  return (
    <View style={styles.week}>
      {week.map((day, i) => (
        <View
          key={day.date}
          accessible
          accessibilityLabel={`${WEEKDAYS[i]}${day.today ? ', today' : ''}${day.sealed ? ', sealed' : ''}`}
          style={styles.day}
        >
          <Text style={[styles.weekday, { color: colors.textSecondary }]}>{'MTWTFSS'[i]}</Text>
          <View
            style={[
              styles.slot,
              day.today && { borderWidth: 2, borderColor: colors.textPrimary },
              !day.sealed && !day.today && {
                borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.ringNone,
                opacity: day.future ? 0.45 : 1,
              },
            ]}
          >
            {day.sealed && (
              <Animated.View style={day.today ? arrive : undefined}>
                <Image accessible={false} source={HANKO} style={styles.mini} />
              </Animated.View>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 28, paddingBottom: 24, paddingHorizontal: 20, gap: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 340, alignSelf: 'center' },
  titleBox: { flexShrink: 1, justifyContent: 'center' },
  title: { fontFamily: fonts.sansRegular, fontSize: 16 },
  strike: { position: 'absolute', left: -4, top: 5 },
  stage: { width: 150, height: 150, marginTop: 28, alignItems: 'center', justifyContent: 'center' },
  bleed: { position: 'absolute', top: 9, left: 9, right: 9, bottom: 9, borderRadius: 22, backgroundColor: VERMILION },
  hanko: { width: 150, height: 150 },
  words: { alignItems: 'center', marginTop: 20 },
  heading: { fontFamily: fonts.sansSemiBold, fontSize: 24 },
  caption: { fontFamily: fonts.monoRegular, fontSize: 13, marginTop: 6, letterSpacing: 0.3 },
  week: { flexDirection: 'row', width: '100%', maxWidth: 340, marginTop: 36, justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: 6, flex: 1 },
  weekday: { fontFamily: fonts.monoRegular, fontSize: 11 },
  slot: {
    width: 30, height: 30, borderRadius: 7, alignItems: 'center', justifyContent: 'center',
    transform: [{ rotate: '-6deg' }],
  },
  mini: { width: 32, height: 32 },
});
