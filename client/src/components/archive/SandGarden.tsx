import React, { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, Path, RadialGradient, Stop, Text as SvgText } from 'react-native-svg';
import { useColors, useScheme } from '../../theme/ThemeContext';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import type { Task } from '../../data/types';
import { gardenMonths, type GardenMonth } from './garden';

/** The garden is laid out on a 390 × 430 bed, widened at the sides to fill the space it is given. */
const BED_W = 390;
const BED_H = 430;
const MAX_HEIGHT = 380;
const RAKE_GAP = 9;
const RING_GAP = 8;
/** All rings of one stone fit inside this, however many there are. */
const RING_SPREAD = 48;
const DRAW_DELAY = 600;
const DRAW_MS = 3500;

/**
 * Where each stone sits, by how many months the garden holds. Oldest first, so
 * the current month always lands in the last spot, low and toward the front.
 */
const SLOTS: [number, number][][] = [
  [],
  [[195, 190]],
  [[120, 140], [262, 290]],
  [[88, 120], [292, 150], [186, 320]],
  [[78, 110], [296, 96], [104, 296], [282, 322]],
  [[70, 100], [302, 90], [192, 200], [92, 330], [290, 330]],
  [[62, 110], [300, 86], [196, 170], [92, 300], [290, 262], [208, 358]],
];

const SHORT_MONTH = new Intl.DateTimeFormat(undefined, { month: 'short' });
const LONG_MONTH = new Intl.DateTimeFormat(undefined, { month: 'long' });

const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

/** A small, stable pseudo-random number from a string, so a month's stone keeps its shape. */
function seeded(key: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** A river stone: wide, flat-bottomed, heavier on the right. `a` is its half-width. */
function stonePath(cx: number, cy: number, a: number, lean: number): string {
  const y = cy + 2;
  const f = (n: number) => n.toFixed(1);
  return (
    `M${f(cx - a)} ${f(y)} ` +
    `C${f(cx - a)} ${f(y - 0.975 * a)} ${f(cx - (0.2 - lean) * a)} ${f(y - 1.05 * a)} ${f(cx + (0.3 + lean) * a)} ${f(y - 0.85 * a)} ` +
    `C${f(cx + a)} ${f(y - 0.64 * a)} ${f(cx + 1.1 * a)} ${f(cy)} ${f(cx + 0.7 * a)} ${f(y + 0.24 * a)} ` +
    `C${f(cx)} ${f(y + 0.45 * a)} ${f(cx - a)} ${f(y + 0.31 * a)} ${f(cx - a)} ${f(y)}Z`
  );
}

function mossPath(cx: number, cy: number, a: number): string {
  const x = cx - 0.7 * a;
  const y = cy + 2 - 0.6 * a;
  return `M${x.toFixed(1)} ${y.toFixed(1)} q${(0.5 * a).toFixed(1)} ${(-0.48 * a).toFixed(1)} ${(1.1 * a).toFixed(1)} ${(-0.27 * a).toFixed(1)} q${(-0.3 * a).toFixed(1)} ${(0.27 * a).toFixed(1)} ${(-1.1 * a).toFixed(1)} ${(0.27 * a).toFixed(1)}z`;
}

/** Long, shallow waves raked straight across the bed. */
function rakeLines(width: number): string[] {
  const lines: string[] = [];
  for (let y = RAKE_GAP / 2 + 5; y < BED_H; y += RAKE_GAP) {
    let d = `M-10 ${y}`;
    for (let x = -10; x < width + 10; x += 65) {
      const wobble = (seeded(`${x}:${y}`, 3) - 0.5) * 3;
      d += ` Q${x + 32} ${(y + wobble).toFixed(1)} ${x + 65} ${y}`;
    }
    lines.push(d);
  }
  return lines;
}

/** Grains of darker sand, scattered once per bed width. */
function grains(width: number): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = [];
  const n = Math.round((width * BED_H) / 900);
  for (let i = 0; i < n; i++) {
    out.push({
      x: seeded(`gx${i}`, 7) * width,
      y: seeded(`gy${i}`, 11) * BED_H,
      r: 0.5 + seeded(`gr${i}`, 13) * 0.6,
    });
  }
  return out;
}

function ellipseLength(rx: number, ry: number): number {
  // Ramanujan's approximation, plenty for a dash.
  return Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
}

interface Palette {
  sand: string;
  rake: string;
  ring: string;
  fresh: string;
  label: string;
  labelNow: string;
  stone: [string, string, string];
  shade: number;
  grain: string;
  moss: string;
}

function usePalette(): Palette {
  const dark = useScheme() === 'dark';
  const colors = useColors();
  return dark
    ? {
        sand: '#2A2722',
        rake: '#35312A',
        ring: '#474034',
        fresh: '#BBA77C',
        label: '#ABA597',
        labelNow: colors.textPrimary,
        stone: ['#A3A098', '#65625B', '#3A3833'],
        shade: 0.4,
        grain: '#000000',
        moss: '#7E9C5C',
      }
    : {
        sand: '#EDE6D6',
        rake: '#D3C9B3',
        ring: '#CFC5AF',
        fresh: '#8E7F5E',
        label: '#55554F',
        labelNow: colors.textPrimary,
        stone: ['#8C8A84', '#55534E', '#2E2D2A'],
        shade: 0.12,
        grain: '#5A4C33',
        moss: '#6E8A4E',
      };
}

/** A ring raked today, drawn in from nothing along its own length. */
function FreshRing({ cx, cy, rx, ry, color }: { cx: number; cy: number; rx: number; ry: number; color: string }) {
  const reduced = useReducedMotion();
  const length = ellipseLength(rx, ry);
  const drawn = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      drawn.value = 1;
      return;
    }
    drawn.value = withDelay(DRAW_DELAY, withTiming(1, { duration: DRAW_MS, easing: Easing.inOut(Easing.quad) }));
  }, [drawn, reduced]);
  const props = useAnimatedProps(() => ({
    strokeDashoffset: length * (1 - drawn.value),
    // A dash of no length still leaves a speck on some renderers.
    strokeOpacity: drawn.value < 0.003 ? 0 : 1,
  }));
  return (
    <AnimatedEllipse
      cx={cx}
      cy={cy}
      rx={rx}
      ry={ry}
      fill="none"
      stroke={color}
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeDasharray={[length, length]}
      animatedProps={props}
    />
  );
}

function Stone({ month, cx, cy, palette, gradient }: { month: GardenMonth; cx: number; cy: number; palette: Palette; gradient: string }) {
  const a = 19 + Math.min(9, Math.sqrt(month.count) * 0.55) + (seeded(month.key, 1) - 0.5) * 3;
  const ry = (rx: number) => rx * 0.62;
  const step = month.rings > 0 ? Math.min(RING_GAP, RING_SPREAD / month.rings) : RING_GAP;
  const rings = Array.from({ length: month.rings }, (_, i) => a + 6 + i * step);
  const clear = (rings.at(-1) ?? a) + 6;
  const lean = (seeded(month.key, 2) - 0.5) * 0.2;
  const name = SHORT_MONTH.format(month.start).toUpperCase();
  // Under the rings, unless that runs off the bed: then above them.
  const below = cy + ry(clear) + 14;
  const labelY = below > BED_H - 6 ? cy - ry(clear) - 6 : below;
  return (
    <G>
      {/* The rake goes round a stone, so the straight lines stop short of it. */}
      <Ellipse cx={cx} cy={cy} rx={clear} ry={ry(clear)} fill={palette.sand} />
      {rings.map((rx, i) =>
        i >= month.rings - month.newRings ? (
          <FreshRing key={i} cx={cx} cy={cy} rx={rx} ry={ry(rx)} color={palette.fresh} />
        ) : (
          <Ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry(rx)} fill="none" stroke={palette.ring} strokeWidth={1.3} />
        )
      )}
      <Ellipse cx={cx + 2} cy={cy + 5} rx={a} ry={a * 0.48} fill="#000000" opacity={palette.shade} />
      <Path d={stonePath(cx, cy, a * 1.02, lean)} fill={`url(#${gradient})`} />
      {!month.current && month.rings >= 4 && <Path d={mossPath(cx, cy, a)} fill={palette.moss} opacity={0.85} />}
      <SvgText
        x={cx}
        y={labelY}
        textAnchor="middle"
        fontFamily={fonts.monoRegular}
        fontSize={11}
        fill={month.current ? palette.labelNow : palette.label}
      >
        {`${name} · ${month.count}`}
      </SvgText>
    </G>
  );
}

/**
 * The archive as a raked sand garden: a stone for each of the last six months,
 * and a raked ring around it for every two dozen tasks finished in it. A ring
 * that today's work completed draws itself in, unless Reduce Motion is on.
 */
export default function SandGarden({ tasks, now }: { tasks: Task[]; now: Date }) {
  const styles = useStyles();
  const palette = usePalette();
  const [width, setWidth] = useState(0);
  const dayKey = now.toDateString();
  const months = useMemo(
    () => gardenMonths(tasks, now),
    // Recounted when the tasks change or the day turns, not on every render's fresh `now`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, dayKey]
  );
  const height = width ? Math.min(MAX_HEIGHT, (width * BED_H) / BED_W) : 0;
  const bedW = height ? Math.max(BED_W, (BED_H * width) / height) : BED_W;
  const inset = (bedW - BED_W) / 2;
  const lines = useMemo(() => rakeLines(bedW), [bedW]);
  const sand = useMemo(() => grains(bedW), [bedW]);

  if (months.length === 0) return null;

  const total = months.reduce((sum, m) => sum + m.count, 0);
  const slots = SLOTS[months.length];
  const current = months.at(-1)!;
  const since = LONG_MONTH.format(months[0].start);
  const description =
    'Sand garden. ' +
    months
      .map((m) => `${LONG_MONTH.format(m.start)}: ${m.count} finished, ${m.rings} ${m.rings === 1 ? 'ring' : 'rings'}.`)
      .join(' ');

  return (
    <View style={styles.wrap}>
      <View
        style={[styles.bed, { height: height || undefined, backgroundColor: palette.sand }]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={description}
      >
        {height > 0 && (
          <Svg width={width} height={height} viewBox={`0 0 ${bedW} ${BED_H}`}>
            <Defs>
              <RadialGradient id="gardenStone" cx="35%" cy="30%" r="90%">
                <Stop offset="0" stopColor={palette.stone[0]} />
                <Stop offset="0.6" stopColor={palette.stone[1]} />
                <Stop offset="1" stopColor={palette.stone[2]} />
              </RadialGradient>
            </Defs>
            <G fill="none" stroke={palette.rake} strokeWidth={1.3} strokeLinecap="round">
              {lines.map((d) => (
                <Path key={d} d={d} />
              ))}
            </G>
            <G transform={`translate(${inset} 0)`}>
              {months.map((month, i) => (
                <Stone
                  key={month.key}
                  month={month}
                  cx={slots[i][0]}
                  cy={slots[i][1]}
                  palette={palette}
                  gradient="gardenStone"
                />
              ))}
            </G>
            <G fill={palette.grain} opacity={0.18}>
              {sand.map((g, i) => (
                <Circle key={i} cx={g.x} cy={g.y} r={g.r} />
              ))}
            </G>
          </Svg>
        )}
      </View>
      <View style={styles.summary}>
        <Text style={styles.total}>{total}</Text>
        <Text style={styles.since}>finished since {since}</Text>
      </View>
      <Text style={styles.caption}>
        Each stone is a month. Every two dozen finished tasks rake another ring around it.
        {current.newRings > 0 &&
          ` Today's work raked ${current.newRings === 1 ? 'a new ring' : `${current.newRings} new rings`} around ${LONG_MONTH.format(current.start)}.`}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { marginTop: 2, marginBottom: 6 },
  bed: {
    marginHorizontal: 12,
    borderRadius: 14,
    overflow: 'hidden',
    minHeight: 200,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 14,
    marginHorizontal: 16,
  },
  total: {
    fontFamily: fonts.sansBold,
    fontSize: 28,
    color: c.textPrimary,
  },
  since: {
    fontFamily: fonts.monoRegular,
    fontSize: 13,
    color: c.textSecondary,
  },
  caption: {
    marginTop: 4,
    marginHorizontal: 16,
    fontFamily: fonts.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    color: c.textSecondary,
  },
}));
