import React, { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path, Polygon } from 'react-native-svg';
import { fonts } from '../../theme/typography';
import { useColors } from '../../theme/ThemeContext';
import { makeStyles } from '../../theme/styles';

/** A thousand cranes, strung as twenty-five strands of forty. */
export const CRANE_GOAL = 1000;
const STRANDS = 25;
const PER_STRAND = CRANE_GOAL / STRANDS;
/** Past this a strand only gets further apart, and the field stops reading as one string of paper. */
const MAX_CELL = 17;
/**
 * How long a new crane waits before it falls: until the check-off's burst and
 * the ring have played, so they never share the frame budget.
 */
const ARRIVE_DELAY = 900;

/** The app's crane, in a 32-unit box: the head, the neck, the long raised wing. */
export const CRANE_BODY = '2,13 8,10.5 10,12 13.5,21 30,4 15,26 13,26 8,13';
/** The fold under the wing, a shade darker. */
const CRANE_FOLD = '13.5,21 30,4 15,26';

interface Props {
  /** One colour per folded crane, oldest first. */
  cranes: string[];
  /** Since when, for the caption. */
  since?: string;
  /** Rows of cranes to show; the rest of each strand is drawn as bare thread. */
  maxHeight?: number;
  /** Each habit's share, listed beside the field when there is room. */
  legend?: { id: string; name: string; color: string; count: number }[];
  /** Put the count and legend beside the field rather than above it. */
  side?: boolean;
}

/**
 * Every day a habit was kept, folded into a paper crane and strung on a thread.
 *
 * The count never goes down — a missed day folds nothing, it unfolds nothing —
 * so this is the one record here that only grows. A crane folded while you
 * watch drops onto its strand with a small swing; the rest are still.
 */
export default function CraneField({ cranes, since, maxHeight, legend, side }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const count = cranes.length;
  const shown = Math.min(count, CRANE_GOAL);

  const fieldW = Math.min(width, MAX_CELL * STRANDS);
  const cellW = fieldW / STRANDS;
  const cellH = cellW * 0.62;
  const crane = cellW * 0.86;
  const fieldH = Math.min(maxHeight ?? Infinity, PER_STRAND * cellH + cellW);

  // The newest crane is the one that moves; anything older is already hung.
  // Worked out during render rather than in an effect, so the new crane is
  // never drawn hanging for a frame before it starts to fall.
  const [seen, setSeen] = useState(count);
  const [arriving, setArriving] = useState<number | null>(null);
  if (count !== seen) {
    setSeen(count);
    setArriving(count > seen ? count - 1 : null);
  }

  const slot = (i: number) => {
    const strand = Math.floor(i / PER_STRAND);
    const row = i % PER_STRAND;
    // Alternate strands hang half a step lower, so the field reads as threads
    // rather than a grid.
    return { x: strand * cellW + (cellW - crane) / 2, y: cellW * 0.3 + row * cellH + (strand % 2) * cellH * 0.5 };
  };

  // The hung cranes only change when one is added or taken away, so they are
  // keyed on their colours rather than on the array, which is new every render.
  const hung = cranes.slice(0, shown).join(',');

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.floor(e.nativeEvent.layout.width));

  const head = (
    <View style={side ? styles.sideHead : styles.head}>
      <Text style={styles.count}>
        {count.toLocaleString()}
        <Text style={styles.goal}> / {CRANE_GOAL.toLocaleString()}</Text>
      </Text>
      <Text style={styles.caption}>
        {count >= CRANE_GOAL ? 'A thousand cranes. Make a wish.' : since ? `cranes folded since ${since}` : 'cranes folded'}
      </Text>
      {side && (
        <Text style={styles.blurb}>
          Every day you keep a habit folds a paper crane. Missed days fold nothing, and take nothing away.
        </Text>
      )}
      {side &&
        legend?.map((l) => (
          <View key={l.id} style={styles.legendRow}>
            <Svg width={14} height={14} viewBox="0 0 32 32">
              <Polygon points={CRANE_BODY} fill={l.color} />
            </Svg>
            <Text style={styles.legendName} numberOfLines={1}>
              {l.name}
            </Text>
            <Text style={styles.legendCount}>{l.count}</Text>
          </View>
        ))}
    </View>
  );

  return (
    <View style={side && styles.sideLayout}>
      {head}
      <View onLayout={onLayout} style={[{ height: width ? fieldH : 120 }, side && styles.sideField]}>
        {!!width && (
          <Svg width={fieldW} height={fieldH} style={{ alignSelf: 'center' }}>
            <Path
              d={Array.from({ length: STRANDS }, (_, s) => `M${s * cellW + cellW / 2} 0V${fieldH}`).join('')}
              stroke={colors.dividerStrong}
              strokeWidth={0.75}
            />
            <StillCranes
              hung={hung}
              skip={arriving}
              cellW={cellW}
              crane={crane}
              fieldH={fieldH}
            />
          </Svg>
        )}
        {arriving !== null && !!width && slot(arriving).y + crane <= fieldH && (
          <ArrivingCrane
            key={arriving}
            color={cranes[arriving]}
            x={slot(arriving).x + (width - fieldW) / 2}
            y={slot(arriving).y}
            size={crane}
            onDone={() => setArriving(null)}
          />
        )}
      </View>
    </View>
  );
}

/** A polygon's points, parsed once. */
const parsePoints = (points: string) => points.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
const BODY_POINTS = parsePoints(CRANE_BODY);
const FOLD_POINTS = parsePoints(CRANE_FOLD);

/** A polygon placed at (x, y), scaled, and tilted about the crane's centre, as path commands. */
function placed(points: [number, number][], x: number, y: number, scale: number, tilt: number): string {
  const rad = (tilt * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let d = '';
  for (let i = 0; i < points.length; i++) {
    const px = points[i][0] - 16;
    const py = points[i][1] - 16;
    const rx = (px * cos - py * sin + 16) * scale + x;
    const ry = (px * sin + py * cos + 16) * scale + y;
    d += `${i === 0 ? 'M' : 'L'}${rx.toFixed(1)} ${ry.toFixed(1)}`;
  }
  return `${d}Z`;
}

/**
 * Every crane already on its thread, drawn as one shape per colour plus one
 * for all the folds. A shape per crane would be a native view per crane —
 * thousands, at a full field — and the system walks every view on screen for
 * focus and accessibility, often more than once a frame. A handful of paths
 * keeps that cost flat however many cranes are hung.
 *
 * Renders only when the set of cranes or the field's size changes, never
 * because the screen around it did, which is what a check-off does.
 */
const StillCranes = React.memo(function StillCranes({
  hung,
  skip,
  cellW,
  crane,
  fieldH,
}: {
  hung: string;
  skip: number | null;
  cellW: number;
  crane: number;
  fieldH: number;
}) {
  const fills = hung ? hung.split(',') : [];
  const cellH = cellW * 0.62;
  const scale = crane / 32;
  const bodies = new Map<string, string>();
  let folds = '';
  for (let i = 0; i < fills.length; i++) {
    if (i === skip) continue;
    const strand = Math.floor(i / PER_STRAND);
    const row = i % PER_STRAND;
    const x = strand * cellW + (cellW - crane) / 2;
    const y = cellW * 0.3 + row * cellH + (strand % 2) * cellH * 0.5;
    if (y + crane > fieldH) continue;
    // Each crane tilts a little, one way or the other, as paper on a thread does.
    const tilt = ((i * 37) % 17) - 8;
    bodies.set(fills[i], (bodies.get(fills[i]) ?? '') + placed(BODY_POINTS, x, y, scale, tilt));
    folds += placed(FOLD_POINTS, x, y, scale, tilt);
  }
  return (
    <>
      {[...bodies].map(([fill, d]) => (
        <Path key={fill} d={d} fill={fill} />
      ))}
      {!!folds && <Path d={folds} fill="#000" opacity={0.14} />}
    </>
  );
});

/**
 * The newest crane, folded in place: it unfolds from a flat sliver, drops a
 * little onto its thread, and swings to rest.
 */
function ArrivingCrane({
  color,
  x,
  y,
  size,
  onDone,
}: {
  color: string;
  x: number;
  y: number;
  size: number;
  onDone: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const fold = useSharedValue(reduceMotion ? 1 : 0);
  const swing = useSharedValue(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    // Handed back to the still field once it has settled.
    const t = setTimeout(() => done.current(), reduceMotion ? 0 : ARRIVE_DELAY + 2400);
    if (reduceMotion) return () => clearTimeout(t);
    fold.value = withDelay(ARRIVE_DELAY, withTiming(1, { duration: 520, easing: Easing.out(Easing.back(1.6)) }));
    swing.value = withDelay(
      ARRIVE_DELAY + 380,
      withSequence(
        withTiming(14, { duration: 160 }),
        withSpring(0, { damping: 4, stiffness: 120 })
      )
    );
    return () => clearTimeout(t);
  }, [reduceMotion, fold, swing]);

  const style = useAnimatedStyle(() => ({
    opacity: interpolate(fold.value, [0, 0.25], [0, 1], 'clamp'),
    transform: [
      { translateY: interpolate(fold.value, [0, 1], [-size * 1.6, 0]) },
      { rotate: `${swing.value}deg` },
      { scaleY: interpolate(fold.value, [0, 0.6, 1], [0.1, 1.15, 1]) },
      { scaleX: interpolate(fold.value, [0, 1], [0.6, 1]) },
    ],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.arriving, { left: x, top: y, width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Polygon points={CRANE_BODY} fill={color} />
        <Polygon points={CRANE_FOLD} fill="#000" opacity={0.14} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  arriving: { position: 'absolute' },
});

const useStyles = makeStyles((c) => ({
  sideLayout: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  sideHead: { flex: 1, minWidth: 180, gap: 4 },
  sideField: { width: MAX_CELL * STRANDS, flexShrink: 1 },
  blurb: { marginTop: 8, marginBottom: 10, fontFamily: fonts.sansRegular, fontSize: 13.5, lineHeight: 19, color: c.textSecondary },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3 },
  legendName: { flex: 1, fontFamily: fonts.sansRegular, fontSize: 13.5, color: c.textPrimary },
  legendCount: { fontFamily: fonts.monoRegular, fontSize: 12, color: c.textTertiary },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 10, flexWrap: 'wrap' },
  count: { fontFamily: fonts.sansSemiBold, fontSize: 26, color: c.textPrimary },
  goal: { fontFamily: fonts.sansRegular, fontSize: 16, color: c.textTertiary },
  caption: { fontFamily: fonts.monoRegular, fontSize: 12, color: c.textTertiary },
}));
