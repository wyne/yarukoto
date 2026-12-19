import React, { memo, useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, Platform, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Animated, {
  Easing, SharedValue, cancelAnimation, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { dayRangeLabel, toISODate } from '../../data/dateUtils';
import { DESKTOP_UI } from '../../data/platform';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useScheme } from '../../theme/ThemeContext';
import { ART_H, ART_W, Mote, Scene, sceneFor } from './seasonScenes';
import { solarTermFor } from './solarTerms';

/** One turn of the scene's clock. Every mote makes a whole number of trips in it. */
const CYCLE_MS = 60_000;
/**
 * Steps the clock is read in: 30 a second. Nothing in a scene covers more than a
 * fraction of a point in one, so more would be work nobody can see, and it would
 * be taken from whatever else is on screen — a window being resized, most of all.
 */
const STEPS = (CYCLE_MS / 1000) * 30;
const TAU = Math.PI * 2;
/** Where the drawing starts: under the header row's buttons. */
const ART_TOP = DESKTOP_UI ? 34 : 40;

const MINCHO = Platform.select({
  ios: 'Hiragino Mincho ProN',
  android: 'serif',
  default: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif',
});

/** The most of the header's width the drawing takes, so it stays off the title. */
const ART_SHARE = 0.55;

/**
 * The Plan header, dressed for the time of year: a drawing for the current
 * solar term behind the title, and the term's name under it.
 *
 * The term changes every fortnight or so, which is often enough to notice and
 * rare enough not to become wallpaper. The drawing moves slowly while Plan is
 * in front, holds still when it isn't, and never moves under Reduce Motion.
 *
 * Nothing here renders or redraws as the window is resized. The wash is a
 * native gradient and the drawing hangs from the right edge at a fixed size, so
 * both follow the header's own layout; only a header too narrow for the whole
 * drawing scales it, and that is a transform.
 *
 * `bleed` is the space the screen leaves above the header. The wash reaches up
 * through it, so it meets the top edge rather than stopping short of it.
 */
export default function SeasonBand({ date, bleed, children }: { date: Date; bleed: number; children: React.ReactNode }) {
  const styles = useStyles();
  const scheme = useScheme();
  const day = toISODate(date);
  // Keyed on the day, not the instant: the screen hands over a new Date every render.
  const span = useMemo(() => solarTermFor(date), [day]);
  const scene = useMemo(() => sceneFor(span.term.scene, scheme), [span, scheme]);
  // The height is state because the drawing is sized from it, and it changes
  // only with the text size. The width changes on every frame of a resize, so
  // it goes straight to the UI thread.
  const [height, setHeight] = useState(0);
  const bandWidth = useSharedValue(0);
  const onLayout = (e: LayoutChangeEvent) => {
    bandWidth.value = e.nativeEvent.layout.width;
    setHeight(e.nativeEvent.layout.height);
  };
  const wash = useMemo(() => washStyle(scene.tint), [scene]);
  const { term, start, end } = span;
  const range = dayRangeLabel(start, end);

  return (
    <View onLayout={onLayout} style={styles.band}>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { top: -bleed }, wash]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {height > ART_TOP && <SeasonArt scene={scene} top={bleed + ART_TOP} height={height - ART_TOP} bandWidth={bandWidth} />}
      </View>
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
function washStyle(tint: string): ViewStyle {
  const gradient = `linear-gradient(to right, ${tint}00 20%, ${tint} 75%)`;
  return Platform.OS === 'web'
    ? ({ backgroundImage: gradient } as ViewStyle)
    : { experimental_backgroundImage: gradient };
}

/**
 * The drawing, hung from the right under the header row's buttons, so a branch
 * doesn't run through them.
 *
 * What holds still is drawn once. What moves is a view of its own, moved by
 * transform and opacity alone: those reach the screen without a layout pass or
 * a redraw, where animating the drawing's own shapes took both on every frame.
 */
const SeasonArt = memo(function SeasonArt({ scene, top, height, bandWidth }: {
  scene: Scene; top: number; height: number; bandWidth: SharedValue<number>;
}) {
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

  const step = useDerivedValue(() => Math.floor(clock.value * STEPS) / STEPS);

  /** Points per unit of the drawing's box. */
  const k = height / ART_H;
  const width = ART_W * k;
  const fit = useAnimatedStyle(() => ({
    transform: [{ scale: Math.min(1, (bandWidth.value * ART_SHARE) / width) }],
  }));

  return (
    <Animated.View style={[artStyles.art, { top, width, height }, fit]}>
      <Svg width={width} height={height} viewBox={`0 0 ${ART_W} ${ART_H}`}>
        {scene.still.map((shape, i) =>
          shape.kind === 'stroke' ? (
            <Path key={i} d={shape.d} stroke={shape.color} strokeWidth={shape.width ?? 2} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={shape.opacity} />
          ) : (
            <Path key={i} d={shape.d} fill={shape.color} opacity={shape.opacity} />
          ),
        )}
      </Svg>
      {scene.blades && scene.blades.blades.map((blade, i) => (
        <Blade key={i} clock={step} k={k} blade={blade} color={scene.blades!.color} width={scene.blades!.width} plume={scene.blades!.plume} />
      ))}
      {scene.motes.map((mote, i) => <MoteView key={i} clock={step} k={k} mote={mote} />)}
    </Animated.View>
  );
});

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

function MoteView({ clock, k, mote }: { clock: SharedValue<number>; k: number; mote: Mote }) {
  const { shape } = mote;
  const r = (shape ? Math.max(...shape.map(Math.abs)) * Math.SQRT2 : mote.r ?? 2) * k;
  const style = useAnimatedStyle(() => {
    const at = place(mote, clock.value);
    return {
      opacity: at.opacity,
      transform: [
        { translateX: at.x * k - r },
        { translateY: at.y * k - r },
        { rotate: `${shape ? at.spin : 0}rad` },
      ],
    };
  });
  const box = { width: r * 2, height: r * 2 };
  if (!shape) {
    return <Animated.View style={[artStyles.piece, box, { borderRadius: r, backgroundColor: mote.color }, style]} />;
  }
  const u = r / k;
  return (
    <Animated.View style={[artStyles.piece, box, style]}>
      <Svg width={r * 2} height={r * 2} viewBox={`${-u} ${-u} ${u * 2} ${u * 2}`}>
        <Path d={outline(shape)} fill={mote.color} />
      </Svg>
    </Animated.View>
  );
}

function outline(points: readonly number[]): string {
  let d = '';
  for (let i = 0; i < points.length; i += 2) d += (i ? 'L' : 'M') + points[i].toFixed(1) + ' ' + points[i + 1].toFixed(1);
  return d + 'Z';
}

/** Room around a blade for its plume and the thickness of its stroke, in box units. */
const BLADE_PAD = 20;

/**
 * A blade of grass that leans from its root with a slow breeze. Three gusts a
 * turn, staggered along the row.
 */
function Blade({ clock, k, blade: [x, h, lean], color, width, plume }: {
  clock: SharedValue<number>; k: number; blade: readonly [number, number, number]; color: string; width: number; plume?: string;
}) {
  const left = Math.min(x, x + lean) - BLADE_PAD;
  const top = ART_H - h - BLADE_PAD;
  const w = Math.abs(lean) + BLADE_PAD * 2;
  const style = useAnimatedStyle(() => {
    const bend = Math.sin(TAU * (3 * clock.value + x / 97)) * 4;
    return { transform: [{ skewX: `${-Math.atan(bend / h)}rad` }] };
  });
  const dir = lean < 0 ? -1 : 1;
  return (
    <Animated.View
      style={[
        artStyles.piece,
        artStyles.rooted,
        { left: left * k, top: top * k, width: w * k, height: (ART_H - top) * k },
        style,
      ]}
    >
      <Svg width={w * k} height={(ART_H - top) * k} viewBox={`${left} ${top} ${w} ${ART_H - top}`}>
        <Path
          d={`M${x} ${ART_H + 2}Q${x + lean * 0.15} ${ART_H - h * 0.55} ${x + lean} ${ART_H - h}`}
          stroke={color} strokeWidth={width} strokeLinecap="round" fill="none"
        />
        {plume && (
          <Path d={`M${x + lean} ${ART_H - h}q${dir * 8} 4 ${dir * 6} 16`} stroke={plume} strokeWidth={4} strokeLinecap="round" fill="none" />
        )}
      </Svg>
    </Animated.View>
  );
}

const artStyles = StyleSheet.create({
  art: { position: 'absolute', right: 0, overflow: 'hidden', transformOrigin: 'right top' },
  piece: { position: 'absolute', left: 0, top: 0 },
  rooted: { transformOrigin: 'center bottom' },
});

const useStyles = makeStyles((c) => ({
  // Tall enough for the drawing to read as one, short enough to leave the days below their room.
  band: { minHeight: DESKTOP_UI ? 112 : 100 },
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
