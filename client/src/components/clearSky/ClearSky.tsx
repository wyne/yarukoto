import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  SharedValue,
  cancelAnimation,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { FINE_POINTER } from '../../data/platform';
import { fonts } from '../../theme/typography';
import { useScheme } from '../../theme/ThemeContext';
import { makeStyles } from '../../theme/styles';
import { HEADLINES, SkyLook, doneLine, msUntilNextPhase, skyLook, skyPhase } from './skyPhase';

/**
 * An empty Today, painted: hills in ink wash, mist drifting across them, a heron
 * standing in still water, and a crane flying in to cross the sky. The light
 * follows the time of day.
 *
 * Every movement settles. The crane lands its glide, the mist drifts a few
 * times and stops, the ripples fade out, and the scene stays a still picture —
 * a screen nobody has anything left to do on should not keep moving. Under
 * Reduce Motion it is that still picture from the start.
 */

/** The drawing's own size. It is scaled to cover the scene and anchored at the bottom, so the water always shows. */
const VB_W = 996;
const VB_H = 560;

const VERMILION = '#C8372D';

const HERON_X = 300;
const HERON_Y = 488;

const CRANE_FLIGHT_MS = 9000;
const FLAPS = 5;
const MIST_PASSES = 3;
const RIPPLE_MS = 4500;
const RIPPLE_ROUNDS = 3;

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

interface Props {
  /** Tasks completed today. */
  doneToday: number;
  /** The next task with a due date after today, if any, for the line at the foot. */
  nextDue?: { title: string; when: string } | null;
}

export default function ClearSky({ doneToday, nextDue }: Props) {
  const styles = useStyles();
  const scheme = useScheme();
  const phase = usePhase();
  const look = skyLook(phase, scheme);
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const [width, setWidth] = useState(0);

  const { height, art, scale, narrow } = frame(width, window.height);
  const drawn = narrow ? { ...look, sunX: Math.min(Math.max(look.sunX, 300), 790) } : look;

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  return (
    <View
      style={[styles.scene, { height, backgroundColor: look.ground }]}
      onLayout={onLayout}
      accessible
      accessibilityLabel={`${HEADLINES[phase]} ${doneLine(doneToday)}${nextDue ? ` Next due: ${nextDue.title}, ${nextDue.when}.` : ''}`}
    >
      {scale > 0 && (
        <Scene look={drawn} art={art} scale={scale} reduced={reduced} key={phase + scheme} />
      )}
      <Animated.View entering={reduced ? undefined : FadeInDown.delay(600).duration(1200)} style={styles.copy}>
        <Text style={[styles.when, { color: look.muted }]}>{phase.toUpperCase()}</Text>
        <Text style={[styles.headline, { color: look.text }]}>{HEADLINES[phase]}</Text>
        <Text style={[styles.body, { color: look.muted }]}>{doneLine(doneToday)}</Text>
      </Animated.View>
      {nextDue && (
        <View style={styles.foot}>
          <Text style={[styles.footText, { color: look.muted }]} numberOfLines={1}>
            Next due: {nextDue.title}, {nextDue.when}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Below this width the scene stops filling sideways and frames the heron and crane instead. */
const NARROW = 640;
/** The part of the drawing a narrow scene keeps: the heron on the left to the crane on the right. */
const FOCUS_LEFT = 230;
const FOCUS_WIDTH = 600;

/**
 * Where the drawing sits in a scene `width` wide.
 *
 * A wide scene is a landscape: tall enough to feel like a view out of a
 * window, short enough to leave the completed tasks below it in reach, with the
 * drawing scaled to cover it and anchored at the water. A narrow one can't
 * cover its width without cutting off the birds, so it frames them, and grows
 * taller by the room the words need above the hills.
 */
function frame(width: number, windowHeight: number) {
  if (width <= 0) return { height: 300, art: { left: 0, top: 0, width: 0, height: 0 }, scale: 0, narrow: false };
  if (width < NARROW) {
    const scale = width / FOCUS_WIDTH;
    const height = Math.round(215 + 380 * scale);
    return {
      height,
      art: { left: -FOCUS_LEFT * scale, top: height - VB_H * scale, width: VB_W * scale, height: VB_H * scale },
      scale,
      narrow: true,
    };
  }
  const height = Math.round(Math.max(300, Math.min(width * 0.62, windowHeight - 240, 600)));
  const scale = Math.max(width / VB_W, height / VB_H);
  return {
    height,
    art: { left: (width - VB_W * scale) / 2, top: height - VB_H * scale, width: VB_W * scale, height: VB_H * scale },
    scale,
    narrow: false,
  };
}

/** The phase now, moved on when the light changes rather than polled. */
function usePhase() {
  const [phase, setPhase] = useState(() => skyPhase(new Date()));
  useEffect(() => {
    const timer = setTimeout(() => setPhase(skyPhase(new Date())), msUntilNextPhase(new Date()) + 500);
    return () => clearTimeout(timer);
  }, [phase]);
  return phase;
}

interface Art {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * One sheet of the drawing, in its own view so it can move on the UI thread.
 * `bleed` widens the sheet past the drawing's edges, in drawing units, so a
 * sheet that drifts sideways never shows where it ends.
 */
function Layer({ art, scale, bleed = 0, style, children }: { art: Art; scale: number; bleed?: number; style?: object; children: React.ReactNode }) {
  const box = { ...art, left: art.left - bleed * scale, width: art.width + 2 * bleed * scale };
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', ...box }, style]}>
      <Svg width={box.width} height={box.height} viewBox={`${-bleed} 0 ${VB_W + 2 * bleed} ${VB_H}`}>
        {children}
      </Svg>
    </Animated.View>
  );
}

function Scene({ look, art, scale, reduced }: { look: SkyLook; art: Art; scale: number; reduced: boolean }) {
  // 0 is where the mist starts and the crane is off to the left; 1 is the still frame.
  const mist = useSharedValue(reduced ? 1 : 0);
  const mist2 = useSharedValue(reduced ? 1 : 0);
  const flight = useSharedValue(reduced ? 1 : 0);
  const flap = useSharedValue(1);
  const r1 = useSharedValue(1);
  const r2 = useSharedValue(1);
  const r3 = useSharedValue(1);

  useEffect(() => {
    if (reduced) return;
    const drift = (ms: number) => withRepeat(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), MIST_PASSES, true);
    mist.value = drift(26000);
    mist2.value = drift(34000);
    flight.value = withTiming(1, { duration: CRANE_FLIGHT_MS, easing: Easing.bezier(0.3, 0.1, 0.3, 1) });
    flap.value = withRepeat(
      withTiming(0.35, { duration: CRANE_FLIGHT_MS / FLAPS / 2, easing: Easing.inOut(Easing.sin) }),
      FLAPS * 2,
      true
    );
    const ripple = (sv: SharedValue<number>, delay: number) => {
      sv.value = 0;
      sv.value = withDelay(delay, withRepeat(withTiming(1, { duration: RIPPLE_MS, easing: Easing.out(Easing.quad) }), RIPPLE_ROUNDS, false));
    };
    ripple(r1, 0);
    ripple(r2, RIPPLE_MS / 3);
    ripple(r3, (RIPPLE_MS * 2) / 3);
    return () => [mist, mist2, flight, flap, r1, r2, r3].forEach(cancelAnimation);
  }, [reduced]);

  const mistStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (mist.value - 1) * 120 * scale }] }));
  const mist2Style = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - mist2.value) * 90 * scale }] }));
  const craneStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (flight.value - 1) * 520 * scale }, { translateY: (1 - flight.value) * 60 * scale }],
  }));

  const sunReflection = look.sunX - 30;

  return (
    <>
      {/* Sky, sun and hills. */}
      <Layer art={art} scale={scale}>
        <Defs>
          <LinearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={look.ink} stopOpacity={0.9} />
            <Stop offset="1" stopColor={look.ink} stopOpacity={0} />
          </LinearGradient>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0.45" stopColor={look.sun} stopOpacity={0.22} />
            <Stop offset="1" stopColor={look.sun} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={look.sunX} cy={look.sunY} r={130} fill="url(#glow)" />
        <Circle cx={look.sunX} cy={look.sunY} r={58} fill={look.sun} opacity={0.92} />
        {/* Each ridge is laid twice, a little apart, the way a second pass of wash leaves a soft edge. */}
        <Path fill="url(#wash)" opacity={Math.min(1, 0.14 * look.wash)} d={FAR_HILLS} transform="translate(7 -5)" />
        <Path fill="url(#wash)" opacity={Math.min(1, 0.24 * look.wash)} d={FAR_HILLS} />
        <Path fill="url(#wash)" opacity={Math.min(1, 0.22 * look.wash)} d={NEAR_HILLS} transform="translate(-6 -4)" />
        <Path fill="url(#wash)" opacity={Math.min(1, 0.44 * look.wash)} d={NEAR_HILLS} />
      </Layer>

      {/* Mist, which is the paper showing through between the hills. */}
      <Layer art={art} scale={scale} bleed={160} style={mistStyle}>
        <Defs>
          <LinearGradient id="mist" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={look.ground} stopOpacity={0} />
            <Stop offset="0.5" stopColor={look.ground} stopOpacity={0.85} />
            <Stop offset="1" stopColor={look.ground} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={-160} y={288} width={VB_W + 320} height={68} fill="url(#mist)" />
      </Layer>
      <Layer art={art} scale={scale} bleed={160} style={mist2Style}>
        <Defs>
          <LinearGradient id="mist2" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={look.ground} stopOpacity={0} />
            <Stop offset="0.5" stopColor={look.ground} stopOpacity={0.7} />
            <Stop offset="1" stopColor={look.ground} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={-160} y={346} width={VB_W + 320} height={50} fill="url(#mist2)" />
      </Layer>

      {/* Water and the heron standing in it. */}
      <Layer art={art} scale={scale}>
        <Rect x={0} y={420} width={VB_W} height={VB_H - 420} fill={look.water} />
        <G stroke={look.ink} strokeLinecap="round" fill="none" opacity={Math.min(1, 0.35 * look.wash)}>
          <Path d="M120 446 H300 M380 470 H520 M620 452 H860 M220 500 H340 M700 512 H900" />
        </G>
        <G stroke={look.sun} strokeLinecap="round" opacity={0.55}>
          <Path d={`M${sunReflection} 436 h60 M${sunReflection + 20} 452 h36 M${sunReflection} 470 h22`} />
        </G>
        <G transform={`translate(${HERON_X} ${HERON_Y})`}>
          {reduced ? (
            <Ellipse cx={0} cy={0} rx={54} ry={6} fill="none" stroke={look.ink} strokeOpacity={0.3} />
          ) : (
            <>
              <Ripple progress={r1} ink={look.ink} />
              <Ripple progress={r2} ink={look.ink} />
              <Ripple progress={r3} ink={look.ink} />
            </>
          )}
        </G>
        <Heron ink={look.ink} />
      </Layer>

      {/* The crane, last, so it crosses in front of everything. */}
      <Layer art={art} scale={scale} style={craneStyle}>
        <FlyingCrane ink={look.ink} flap={flap} />
      </Layer>
    </>
  );
}

const FAR_HILLS =
  'M0 330 C80 300 120 220 190 210 C250 200 270 260 330 250 C400 238 430 150 520 160 C600 170 610 250 690 240 C760 230 800 190 870 200 C930 210 960 250 996 250 L996 420 L0 420Z';
const NEAR_HILLS =
  'M-10 380 C60 360 110 300 170 300 C230 300 250 350 320 340 C380 332 400 290 460 296 C520 302 540 360 610 350 C660 344 700 300 760 310 C830 322 860 370 1000 360 L1000 460 L-10 460Z';

function Ripple({ progress, ink }: { progress: SharedValue<number>; ink: string }) {
  const props = useAnimatedProps(() => {
    const s = interpolate(progress.value, [0, 1], [0.2, 1]);
    return { rx: 90 * s, ry: 10 * s, strokeOpacity: 0.5 * (1 - progress.value) };
  });
  return <AnimatedEllipse cx={0} cy={0} fill="none" stroke={ink} animatedProps={props} />;
}

function Heron({ ink }: { ink: string }) {
  return (
    <G transform={`translate(${HERON_X} ${HERON_Y})`} fill={ink}>
      <Path d="M-4 -2 C-2 -40 4 -60 10 -74 C12 -78 18 -80 22 -76 L14 -70 C8 -56 4 -36 4 -2Z" />
      <Ellipse cx={-12} cy={-58} rx={26} ry={13} transform="rotate(-18 -12 -58)" />
      <Path d="M-34 -52 L-50 -38 L-30 -48Z" />
      <Path d="M-10 -46 L-8 -2 M-14 -46 L-16 -2" stroke={ink} strokeWidth={2} />
      <Circle cx={21} cy={-77} r={2.4} fill={VERMILION} />
    </G>
  );
}

/** A wing's outline with its height scaled by `k` about the shoulder line, `base`. */
function wing(k: number, base: number, pts: number[]): string {
  'worklet';
  const y = (v: number) => base + (v - base) * k;
  const [x0, y0, a, b, c, d, e, f, g, h, i, j, l, m] = pts;
  return `M${x0} ${y(y0)} C${a} ${y(b)} ${c} ${y(d)} ${e} ${y(f)} C${g} ${y(h)} ${i} ${y(j)} ${l} ${y(m)}Z`;
}

const FAR_WING = [-10, -2, -8, -26, 6, -50, 34, -64, 26, -44, 18, -22, 10, -2];
const NEAR_WING = [-6, 0, 4, -14, 20, -26, 44, -30, 32, -18, 22, -8, 12, 1];

function FlyingCrane({ ink, flap }: { ink: string; flap: SharedValue<number> }) {
  const far = useAnimatedProps(() => ({ d: wing(flap.value, -2, FAR_WING) }));
  // The near wing trails the far one a little, as a real downstroke does.
  const near = useAnimatedProps(() => ({ d: wing(Math.min(1, flap.value + 0.12), 1, NEAR_WING) }));
  return (
    <G transform="translate(720 150)" fill={ink} stroke={ink} strokeLinecap="round">
      <Ellipse cx={0} cy={0} rx={17} ry={5.5} stroke="none" />
      <Path d="M-14 -1 L-50 -7" strokeWidth={3} fill="none" />
      <Circle cx={-52} cy={-7.5} r={3.6} stroke="none" />
      <Path d="M-55 -7 L-67 -5" strokeWidth={1.6} fill="none" />
      <Path d="M14 1 L60 5 M14 2 L58 8" strokeWidth={1.6} fill="none" />
      <AnimatedPath animatedProps={far} stroke="none" />
      <AnimatedPath animatedProps={near} stroke="none" opacity={0.6} />
      <Circle cx={-51} cy={-10} r={1.6} fill={VERMILION} stroke="none" />
    </G>
  );
}

const useStyles = makeStyles(() => ({
  scene: {
    borderRadius: 18,
    overflow: 'hidden',
    marginTop: 4,
    // In line with the task cards around it.
    marginHorizontal: FINE_POINTER ? 8 : 12,
  },
  copy: {
    position: 'absolute',
    left: 28,
    right: 28,
    top: 26,
    maxWidth: 560,
  },
  when: {
    fontFamily: fonts.monoRegular,
    fontSize: 12,
    letterSpacing: 1.7,
  },
  headline: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 28,
    lineHeight: 34,
    marginTop: 8,
    marginBottom: 6,
  },
  body: {
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    lineHeight: 22,
  },
  foot: {
    position: 'absolute',
    left: 28,
    right: 28,
    bottom: 20,
  },
  footText: {
    fontFamily: fonts.monoRegular,
    fontSize: 13,
  },
}));
