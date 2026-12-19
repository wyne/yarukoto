import React, { useEffect, useId, useMemo, useState } from 'react';
import { LayoutChangeEvent, Platform, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Animated, {
  Easing, SharedValue, cancelAnimation, useAnimatedProps, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { dayRangeLabel, toISODate } from '../../data/dateUtils';
import { DESKTOP_UI } from '../../data/platform';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useScheme } from '../../theme/ThemeContext';
import { ART_H, ART_W, Mote, Scene, sceneFor } from './seasonScenes';
import { solarTermFor } from './solarTerms';

/** One turn of the scene's clock. Every mote makes a whole number of trips in it. */
const CYCLE_MS = 60_000;
const TAU = Math.PI * 2;
/** Where the drawing starts: under the header row's buttons. */
const ART_TOP = DESKTOP_UI ? 34 : 40;

const MINCHO = Platform.select({
  ios: 'Hiragino Mincho ProN',
  android: 'serif',
  default: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif',
});

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * The Plan header, dressed for the time of year: a drawing for the current
 * solar term behind the title, and the term's name under it.
 *
 * The term changes every fortnight or so, which is often enough to notice and
 * rare enough not to become wallpaper. The drawing moves slowly while Plan is
 * in front, holds still when it isn't, and never moves under Reduce Motion.
 */
export default function SeasonBand({ date, children }: { date: Date; children: React.ReactNode }) {
  const styles = useStyles();
  const scheme = useScheme();
  const day = toISODate(date);
  // Keyed on the day, not the instant: the screen hands over a new Date every render.
  const span = useMemo(() => solarTermFor(date), [day]);
  const scene = useMemo(() => sceneFor(span.term.scene, scheme), [span, scheme]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
  };
  // Hung from the right, kept off the left side where the title is, and below
  // the buttons at the end of the header row so a branch doesn't run through them.
  const artHeight = Math.max(0, size.height - ART_TOP);
  const artWidth = Math.min(artHeight * (ART_W / ART_H), size.width * 0.55);
  const { term, start, end } = span;
  const range = dayRangeLabel(start, end);

  return (
    <View onLayout={onLayout} style={styles.band}>
      {size.width > 0 && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Wash width={size.width} height={size.height} tint={scene.tint} />
          <View style={[styles.art, { width: artWidth }]}>
            <SeasonArt scene={scene} width={artWidth} height={artHeight} />
          </View>
        </View>
      )}
      {children}
      <View
        style={styles.line}
        accessible
        accessibilityLabel={`${term.name}, ${term.meaning.toLowerCase()}, ${range}`}
      >
        <Text style={styles.kanji}>{term.kanji}</Text>
        <Text style={styles.name} numberOfLines={1}>
          {term.name} · {term.meaning}
          <Text style={styles.range}>{'  '}{range}</Text>
        </Text>
      </View>
    </View>
  );
}

/** The scene's colour, rising from nothing behind the title to full at the right edge. */
function Wash({ width, height, tint }: { width: number; height: number; tint: string }) {
  const id = 'wash' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0.2" stopColor={tint} stopOpacity={0} />
          <Stop offset="0.75" stopColor={tint} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill={`url(#${id})`} />
    </Svg>
  );
}

function SeasonArt({ scene, width, height }: { scene: Scene; width: number; height: number }) {
  const clock = useSharedValue(0);
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const moving = focused && !reduced;

  useEffect(() => {
    if (!moving) {
      cancelAnimation(clock);
      // Under Reduce Motion every mote rests where its trip begins, which is
      // spread out by design; merely leaving Plan keeps the picture as it was.
      if (reduced) clock.value = 0;
      return;
    }
    // Motion depends only on the clock's fraction, so a repeat that jumps back
    // to its start is seamless, and the scene picks up where it was left.
    const from = clock.value % 1;
    clock.value = from;
    clock.value = withRepeat(withTiming(from + 1, { duration: CYCLE_MS, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(clock);
  }, [moving, reduced, clock]);

  if (width <= 0 || height <= 0) return null;
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${ART_W} ${ART_H}`}
      preserveAspectRatio="xMaxYMin meet"
    >
      {scene.still.map((shape, i) =>
        shape.kind === 'stroke' ? (
          <Path key={i} d={shape.d} stroke={shape.color} strokeWidth={shape.width ?? 2} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={shape.opacity} />
        ) : (
          <Path key={i} d={shape.d} fill={shape.color} opacity={shape.opacity} />
        ),
      )}
      {scene.blades && <Blades clock={clock} {...scene.blades} />}
      {scene.motes.map((mote, i) =>
        mote.shape ? <ShapeMote key={i} clock={clock} mote={mote} /> : <DotMote key={i} clock={clock} mote={mote} />,
      )}
    </Svg>
  );
}

interface Place { x: number; y: number; spin: number; opacity: number }

/** Where a mote is at a given turn of the clock. */
function place(mote: Mote, t: number): Place {
  'worklet';
  const raw = t * mote.laps + mote.phase;
  const p = raw - Math.floor(raw);
  const base = mote.opacity ?? 1;
  switch (mote.motion) {
    case 'fall':
      return {
        x: mote.x - p * 36 + Math.sin(TAU * (2 * p + mote.phase)) * mote.sway,
        y: -10 + p * (ART_H + 20),
        spin: TAU * (2 * p + mote.phase),
        opacity: base,
      };
    case 'rise':
      return {
        x: mote.x + Math.sin(TAU * (p + mote.phase)) * mote.sway,
        y: ART_H + 6 - p * (ART_H + 12),
        spin: 0,
        // Fades in from the ground and out near the top.
        opacity: base * Math.sin(Math.PI * p),
      };
    case 'wander':
      return {
        x: mote.x + Math.sin(TAU * p) * mote.sway,
        y: mote.y + Math.sin(TAU * (2 * p + mote.phase)) * mote.sway * 0.4,
        spin: 0,
        opacity: base * (0.2 + 0.8 * (0.5 + 0.5 * Math.sin(TAU * (3 * p + mote.phase)))),
      };
    case 'glide':
      return { x: mote.x - 80 + p * (ART_W + 160), y: mote.y, spin: 0, opacity: base };
    default:
      return { x: mote.x, y: mote.y, spin: 0, opacity: base };
  }
}

function DotMote({ clock, mote }: { clock: SharedValue<number>; mote: Mote }) {
  const props = useAnimatedProps(() => {
    const at = place(mote, clock.value);
    return { cx: at.x, cy: at.y, opacity: at.opacity };
  });
  return <AnimatedCircle animatedProps={props} r={mote.r ?? 2} fill={mote.color} />;
}

function ShapeMote({ clock, mote }: { clock: SharedValue<number>; mote: Mote }) {
  const points = mote.shape!;
  const props = useAnimatedProps(() => {
    const at = place(mote, clock.value);
    const c = Math.cos(at.spin);
    const s = Math.sin(at.spin);
    let d = '';
    for (let i = 0; i < points.length; i += 2) {
      const x = at.x + points[i] * c - points[i + 1] * s;
      const y = at.y + points[i] * s + points[i + 1] * c;
      d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return { d: d + 'Z', opacity: at.opacity };
  });
  return <AnimatedPath animatedProps={props} fill={mote.color} />;
}

/** Grass that leans with a slow breeze. Three gusts a turn, staggered along the row. */
function Blades({ clock, color, width, blades, plume }: {
  clock: SharedValue<number>; color: string; width: number; blades: [number, number, number][]; plume?: string;
}) {
  const tips = (t: number) => {
    'worklet';
    return blades.map(([x, h, lean]) => {
      const bend = Math.sin(TAU * (3 * t + x / 97)) * 4;
      return [x, h, lean, x + lean + bend, ART_H - h] as const;
    });
  };
  const stems = useAnimatedProps(() => {
    let d = '';
    for (const [x, h, lean, tx, ty] of tips(clock.value)) {
      d += `M${x.toFixed(1)} ${ART_H + 2}Q${(x + lean * 0.15).toFixed(1)} ${(ART_H - h * 0.55).toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`;
    }
    return { d };
  });
  const plumes = useAnimatedProps(() => {
    let d = '';
    for (const [, , lean, tx, ty] of tips(clock.value)) {
      const dir = lean < 0 ? -1 : 1;
      d += `M${tx.toFixed(1)} ${ty.toFixed(1)}q${(dir * 8).toFixed(1)} 4 ${(dir * 6).toFixed(1)} 16`;
    }
    return { d };
  });
  return (
    <>
      <AnimatedPath animatedProps={stems} stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" />
      {plume && <AnimatedPath animatedProps={plumes} stroke={plume} strokeWidth={4} strokeLinecap="round" fill="none" />}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  // Tall enough for the drawing to read as one, short enough to leave the days below their room.
  band: { minHeight: DESKTOP_UI ? 112 : 100 },
  art: { position: 'absolute', top: ART_TOP, right: 0, bottom: 0 },
  line: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 10,
    marginTop: -4,
  },
  kanji: {
    fontFamily: MINCHO,
    fontSize: 16,
    fontWeight: '600',
    color: c.textPrimary,
  },
  name: {
    flexShrink: 1,
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    color: c.textSecondary,
  },
  range: {
    fontFamily: fonts.monoRegular,
    fontSize: 12,
    color: c.textSecondary,
  },
}));
