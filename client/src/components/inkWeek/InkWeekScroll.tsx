import React, { useEffect, useState } from 'react';
import { Image, LayoutChangeEvent, Modal, Platform, ScrollView, Text, View } from 'react-native';
import Animated, {
  Easing, SharedValue, interpolate, useAnimatedProps, useAnimatedStyle, useReducedMotion,
  useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { G, Path, Text as SvgText } from 'react-native-svg';
import { hapticCelebrate } from '../../data/haptics';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import EscapeToClose from '../EscapeToClose';
import Pressable from '../HoverPressable';
import { useWindowSizeWhile } from '../useWindowSelector';
import { InkWeek, headline, outlook, sealFor, summary, weekLabel, weekday } from './inkWeek';

const NIGHT = require('../../../assets/cranes/moon.jpg');

const PAPER = '#F3EEE2';
const INK = '#1F1C18';
const MUTED = '#5E564B';
const ROLLER = '#5A3B26';
const VERMILION = '#C8372D';

// The chart is drawn in these units and scaled to the paper's width.
const VIEW_W = 282;
const VIEW_H = 180;
const BASE = 142;
const STROKE = 200;

// The scroll unrolls, then each day is brushed in, then the best day is sealed.
const UNROLL_MS = 1600;
const BAR_START_MS = 1500;
const BAR_STEP_MS = 180;
const BAR_MS = 700;
const INK_MS = BAR_STEP_MS * 6 + BAR_MS;
const SEAL_AT_MS = BAR_START_MS + INK_MS - 100;
const SEAL_MS = 500;

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface Props {
  week: InkWeek;
  /** Whether it opened by itself on Sunday evening, rather than being asked for. */
  evening: boolean;
  /** Perfect habit days are only counted where habits are kept. */
  showCranes: boolean;
  onClose: () => void;
  onLookBack: () => void;
  onPlan: () => void;
}

export default function InkWeekScroll({ week, evening, showCranes, onClose, onLookBack, onPlan }: Props) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const window = useWindowSizeWhile(true);
  const insets = useSafeAreaInsets();
  const compact = window.width < 540;
  const width = compact ? window.width : 438;
  const height = compact ? window.height : Math.min(820, window.height - 40);
  const top = compact ? insets.top : 0;
  const bottom = compact ? insets.bottom : 0;

  const unroll = useSharedValue(reduced ? 1 : 0);
  const ink = useSharedValue(reduced ? 1 : 0);
  const stamp = useSharedValue(reduced ? 1 : 0);
  const [paperHeight, setPaperHeight] = useState(0);
  const [chartWidth, setChartWidth] = useState(0);
  const seal = sealFor(week);

  useEffect(() => {
    if (reduced) {
      unroll.value = 1;
      ink.value = 1;
      stamp.value = 1;
      return;
    }
    unroll.value = withTiming(1, { duration: UNROLL_MS, easing: Easing.bezier(0.4, 0, 0.2, 1) });
    ink.value = withDelay(BAR_START_MS, withTiming(1, { duration: INK_MS, easing: Easing.linear }));
    if (!seal) return;
    stamp.value = withDelay(SEAL_AT_MS, withTiming(1, { duration: SEAL_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) }));
    const thud = setTimeout(hapticCelebrate, SEAL_AT_MS + SEAL_MS * 0.6);
    return () => clearTimeout(thud);
  }, [reduced, seal, unroll, ink, stamp]);

  // The paper lays out once at full height to be measured, unseen unless it is already unrolled.
  const paperClip = useAnimatedStyle(() => (
    paperHeight ? { height: paperHeight * unroll.value, opacity: 1 } : { opacity: unroll.value >= 1 ? 1 : 0 }
  ));

  const scale = chartWidth / VIEW_W;
  const most = Math.max(1, ...week.days.map((d) => d.done));
  const step = Math.min(11, 118 / most);
  const bars = week.days.map((day, i) => {
    const x = 21 + i * 40;
    const top = BASE - day.done * step;
    return { ...day, x, top, d: barPath(x, top) };
  });
  const best = week.best === -1 ? null : bars[week.best];
  const sealSize = 26;
  const sealX = best ? (best.x + 19 + sealSize > VIEW_W ? best.x - 19 - sealSize : best.x + 19) : 0;
  const sealY = best ? Math.max(0, best.top - 9) : 0;

  const stats: { value: number; label: string }[] = [
    { value: week.done, label: 'Done' },
    { value: week.active, label: week.active === 1 ? 'Day inked' : 'Days inked' },
    showCranes
      ? { value: week.cranes, label: week.cranes === 1 ? 'Crane' : 'Cranes' }
      : { value: best?.done ?? 0, label: 'Best day' },
  ];

  return (
    <Modal visible transparent onRequestClose={onClose} animationType={reduced ? 'none' : 'fade'} statusBarTranslucent>
      <EscapeToClose active inModal onEscape={onClose} style={styles.root}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
        <View style={[styles.panel, { width, height, borderRadius: compact ? 0 : 28 }]}>
          <Image source={NIGHT} accessible={false} resizeMode="cover" style={[styles.night, { width, height }]} />
          <ScrollView contentContainerStyle={{ minHeight: height, paddingTop: top + 12, paddingBottom: bottom + 24 }}>
            <View style={styles.header}>
              <Pressable
                onPress={onClose}
                accessibilityLabel="Close"
                accessibilityRole="button"
                style={({ pressed }) => [styles.circle, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Svg width={18} height={18} viewBox="0 0 20 20">
                  <Path d="M4 4L16 16M4 16L16 4" stroke={PAPER} strokeWidth={2} strokeLinecap="round" />
                </Svg>
              </Pressable>
              <Text style={styles.eyebrow}>{evening ? 'Sunday evening' : 'This week'}</Text>
              <View style={{ width: 44 }} />
            </View>

            <View style={styles.scroll}>
              <View style={[styles.roller, { zIndex: 2 }]} />
              <Animated.View style={[styles.paperClip, paperClip]}>
                <View
                  testID="ink-week-paper"
                  style={[styles.paper, paperHeight ? styles.measured : null]}
                  onLayout={(e: LayoutChangeEvent) => setPaperHeight(Math.ceil(e.nativeEvent.layout.height))}
                >
                  <Text style={styles.label}>{weekLabel(week.start)}</Text>
                  <Text accessibilityRole="header" style={styles.title}>{headline(week)}</Text>
                  <Text style={styles.body}>{summary(week)}</Text>

                  <View
                    style={styles.chart}
                    onLayout={(e: LayoutChangeEvent) => setChartWidth(e.nativeEvent.layout.width)}
                    accessible
                    accessibilityRole="image"
                    accessibilityLabel={'Tasks done each day: ' + week.days.map((d) => `${weekday(d.date)} ${d.done}`).join(', ')}
                  >
                    {chartWidth > 0 && (
                      <>
                        <Svg width={chartWidth} height={VIEW_H * scale} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
                          <Path d={`M6 ${BASE + 8} H${VIEW_W - 6}`} stroke="#CFC5B0" strokeWidth={1} />
                          {bars.map((bar, i) => (
                            <Stroke key={bar.date} d={bar.d} i={i} ink={ink} empty={!bar.done} best={i === week.best} />
                          ))}
                          <G>
                            {bars.map((bar) => (
                              <SvgText
                                key={bar.date}
                                x={bar.x}
                                y={VIEW_H - 8}
                                fontSize={11}
                                fontFamily={fonts.monoRegular}
                                fill={MUTED}
                                textAnchor="middle"
                              >
                                {weekday(bar.date).slice(0, 1)}
                              </SvgText>
                            ))}
                          </G>
                        </Svg>
                        {seal && (
                          <Seal
                            glyph={seal}
                            stamp={stamp}
                            left={sealX * scale}
                            top={sealY * scale}
                            size={sealSize * scale}
                          />
                        )}
                      </>
                    )}
                  </View>

                  <View style={styles.stats}>
                    {stats.map((stat) => (
                      <View key={stat.label} style={styles.stat}>
                        <Text style={styles.statValue}>{stat.value}</Text>
                        <Text style={styles.statLabel}>{stat.label}</Text>
                      </View>
                    ))}
                  </View>
                  <Text style={[styles.body, { marginTop: 18 }]}>{outlook(week)}</Text>
                </View>
              </Animated.View>
              <View style={[styles.roller, { marginTop: -4 }]} />
            </View>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                onPress={onLookBack}
                style={({ pressed }) => [styles.secondary, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={[styles.actionText, { color: PAPER }]}>Look back</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={onPlan}
                style={({ pressed }) => [styles.primary, { opacity: pressed ? 0.76 : 1 }]}
              >
                <Text style={[styles.actionText, { color: '#141C30', fontFamily: fonts.sansSemiBold }]}>Plan next week</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </EscapeToClose>
    </Modal>
  );
}

/** A slightly bowed upstroke from the baseline, the way a brush pulls a bar up the page. */
function barPath(x: number, top: number): string {
  return `M${x} ${BASE} C${x - 2} ${BASE - (BASE - top) / 2} ${x + 2} ${top + 10} ${x} ${top}`;
}

interface StrokeProps {
  d: string;
  i: number;
  ink: SharedValue<number>;
  empty: boolean;
  best: boolean;
}

/**
 * One day's brush stroke: a full stroke of ink with a thinner, paler pass
 * inside it, where the bristles ran dry, both drawn in from the bottom.
 */
function Stroke({ d, i, ink, empty, best }: StrokeProps) {
  const props = useAnimatedProps(() => {
    const at = ink.value * INK_MS - i * BAR_STEP_MS;
    const t = Math.min(1, Math.max(0, at / BAR_MS));
    const eased = 1 - (1 - t) * (1 - t);
    return { strokeDashoffset: STROKE * (1 - eased) };
  });
  if (empty) {
    return <AnimatedPath d={d} animatedProps={props} stroke={INK} strokeOpacity={0.2} strokeWidth={9} strokeLinecap="round" strokeDasharray={STROKE} fill="none" />;
  }
  return (
    <G>
      <AnimatedPath d={d} animatedProps={props} stroke={INK} strokeOpacity={best ? 1 : 0.82} strokeWidth={15} strokeLinecap="round" strokeDasharray={STROKE} fill="none" />
      <AnimatedPath d={d} animatedProps={props} stroke={PAPER} strokeOpacity={0.28} strokeWidth={2} strokeLinecap="round" strokeDasharray={STROKE} fill="none" transform="translate(3 0)" />
      <AnimatedPath d={d} animatedProps={props} stroke={PAPER} strokeOpacity={0.18} strokeWidth={1.2} strokeLinecap="round" strokeDasharray={STROKE} fill="none" transform="translate(-4 2)" />
    </G>
  );
}

function Seal({ glyph, stamp, left, top, size }: { glyph: string; stamp: SharedValue<number>; left: number; top: number; size: number }) {
  const style = useAnimatedStyle(() => {
    const p = stamp.value;
    return {
      opacity: interpolate(p, [0, 0.7, 1], [0, 1, 1]),
      transform: [
        { scale: interpolate(p, [0, 0.7, 1], [1.8, 0.95, 1]) },
        { rotate: interpolate(p, [0, 0.7, 1], [-14, -4, -6]) + 'deg' },
      ],
    };
  });
  return (
    <Animated.View
      testID="ink-week-seal"
      accessible={false}
      pointerEvents="none"
      style={[{
        position: 'absolute', left, top, width: size, height: size, borderRadius: size * 0.19,
        backgroundColor: VERMILION, alignItems: 'center', justifyContent: 'center',
      }, style]}
    >
      <Text style={{ color: PAPER, fontSize: size * 0.64, lineHeight: size * 0.8, fontWeight: '800', fontFamily: SERIF }}>
        {glyph}
      </Text>
    </Animated.View>
  );
}

const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });

const useStyles = makeStyles((c) => ({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: { position: 'absolute', inset: 0, backgroundColor: c.scrim, opacity: c.scrimOpacity },
  panel: { overflow: 'hidden', backgroundColor: '#141C30' },
  night: { position: 'absolute', top: 0, left: 0 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 20 },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff1a' },
  eyebrow: { fontFamily: fonts.monoMedium, fontSize: 12, letterSpacing: 1.7, color: '#C9CEDC', textTransform: 'uppercase' },
  scroll: { marginHorizontal: 28, marginTop: 24, flexGrow: 1 },
  roller: { height: 14, borderRadius: 7, backgroundColor: ROLLER, marginHorizontal: -10 },
  paperClip: { overflow: 'hidden', marginTop: -6 },
  paper: {
    backgroundColor: PAPER, paddingTop: 30, paddingHorizontal: 26, paddingBottom: 26,
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 25, shadowOffset: { width: 0, height: 20 },
  },
  // Once measured, the paper keeps its full height while the clip above it opens.
  measured: { position: 'absolute', top: 0, left: 0, right: 0 },
  label: { fontFamily: fonts.monoRegular, fontSize: 12, letterSpacing: 1.7, color: MUTED, textTransform: 'uppercase' },
  title: { marginTop: 8, fontFamily: SERIF, fontSize: 30, lineHeight: 36, color: INK, letterSpacing: -0.6 },
  body: { marginTop: 6, fontFamily: fonts.sansRegular, fontSize: 14, lineHeight: 21, color: '#4E473E' },
  chart: { marginTop: 18 },
  stats: { flexDirection: 'row', gap: 10, marginTop: 20, paddingTop: 18, borderTopWidth: 1, borderTopColor: '#D9D0BE' },
  stat: { flex: 1 },
  statValue: { fontFamily: fonts.sansBold, fontSize: 26, color: INK },
  statLabel: { fontFamily: fonts.monoRegular, fontSize: 11, letterSpacing: 0.9, color: MUTED, textTransform: 'uppercase' },
  actions: { flexDirection: 'row', gap: 12, marginHorizontal: 28, marginTop: 28 },
  secondary: { flex: 1, minHeight: 50, borderRadius: 25, borderWidth: 1, borderColor: '#ffffff40', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primary: { flex: 1.4, minHeight: 50, borderRadius: 25, backgroundColor: PAPER, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  actionText: { fontFamily: fonts.sansMedium, fontSize: 15, textAlign: 'center' },
}));
