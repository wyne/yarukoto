import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Platform, ScrollView, Text, View } from 'react-native';
import { useAudioPlayer } from 'expo-audio';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import type { CheckInIndex } from '@yarukoto/domain/habits';
import type { Habit } from '../../data/types';
import { fromISODate } from '../../data/dateUtils';
import { loadCraneSound, saveCraneSound } from '../../data/storage';
import { IconChevronLeft, IconChevronRight } from '../../icons/Icons';
import { useScheme } from '../../theme/ThemeContext';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import EscapeToClose from '../EscapeToClose';
import Pressable from '../HoverPressable';
import { useWindowSizeWhile } from '../useWindowSelector';
import { adjacentMonth, craneMonth, historyOn } from './cranes';
import CraneMobile from './CraneMobile';
import CraneReveal, { FOLD_MS } from './CraneReveal';
import { CraneWeek } from './CraneWeek';

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const DAWN = require('../../../assets/cranes/dawn.jpg');
const DUSK = require('../../../assets/cranes/dusk.jpg');
const NIGHT = require('../../../assets/cranes/moon.jpg');

interface Props {
  habits: Habit[];
  index: CheckInIndex;
  today: string;
  celebrate: boolean;
  onClose: () => void;
}

export default function CraneGallery({ habits, index, today, celebrate, onClose }: Props) {
  const styles = useStyles();
  const dark = useScheme() === 'dark';
  const reduced = useReducedMotion();
  const window = useWindowSizeWhile(true);
  const insets = useSafeAreaInsets();
  const compact = window.width < 540;
  const width = compact ? window.width : 438;
  const top = compact ? insets.top : 0;
  const bottom = compact ? insets.bottom : 0;
  const height = compact ? window.height : Math.min(790, window.height - 40);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selection, setSelection] = useState(today);
  const [page, setPage] = useState<'earned' | 'collection' | 'replay'>(celebrate ? 'earned' : 'collection');
  const [replay, setReplay] = useState(0);
  const [sound, setSound] = useState(loadCraneSound);
  const player = useAudioPlayer(require('../../../assets/sounds/crane.wav'));
  const dates = useMemo(() => craneMonth(index, habits, month, today), [index, habits, month, today]);
  const date = dates.includes(selection) ? selection : dates[dates.length - 1];
  const showing = !!date && page !== 'collection';
  const progress = useSharedValue(reduced ? 1 : 0);
  const [dip, setDip] = useState(0);
  const count = useMemo(() => date ? historyOn(index, habits, date).done : 0, [index, habits, date]);
  const earliest = habits.reduce((first, habit) => habit.startDate < first ? habit.startDate : first, today);
  const stage = showing
    ? Math.min(width * 1.12, Math.max(290, height - top - bottom - 304))
    : Math.max(350, dates.length > 24 ? 422 : 0, width * 0.94);
  const ink = !showing ? '#fff5dc' : dark ? '#eff9f0' : '#18382d';
  const muted = !showing ? '#dae2ed' : dark ? '#b3cdc0' : '#4b6357';
  const backgroundColor = !showing ? '#10223a' : dark ? '#182421' : '#f6f6ef';

  useEffect(() => {
    if (!showing) return;
    progress.value = reduced ? 1 : 0;
    if (!reduced) progress.value = withTiming(1, { duration: FOLD_MS, easing: Easing.linear });
  }, [showing, replay, reduced, progress]);

  // The sound track follows the folds, including when sound is switched on
  // partway through. The player owns its native lifetime on unmount.
  useEffect(() => {
    player.pause();
    if (!showing || !sound) return;
    let cancelled = false;
    const start = Math.min(2.61, progress.value * FOLD_MS / 1000);
    player.seekTo(start).then(() => {
      if (!cancelled) player.play();
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [player, progress, showing, sound, replay, dip]);

  const copy = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, (progress.value - 0.78) * 5)),
    transform: [{ translateY: 12 * (1 - progress.value) }],
  }));

  const toggleSound = () => {
    saveCraneSound(!sound);
    setSound(!sound);
  };
  const choose = (next: string) => {
    if (date === next) setPage('replay');
    else setSelection(next);
  };
  const close = () => {
    if (showing && page === 'replay') setPage('collection');
    else onClose();
  };
  const button = (label: string, onPress: () => void, icon: React.ReactNode, disabled = false) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={({ pressed }) => [styles.circle, { backgroundColor: dark || !showing ? '#ffffff20' : '#ffffffab', opacity: disabled ? 0.32 : pressed ? 0.6 : 1 }]}
    >
      {icon}
    </Pressable>
  );

  return (
    <Modal visible transparent onRequestClose={close} animationType={reduced ? 'none' : 'fade'} statusBarTranslucent>
      <EscapeToClose active inModal onEscape={close} style={styles.root}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
        <View style={{ width, height, overflow: 'hidden', borderRadius: compact ? 0 : 28, backgroundColor }}>
          <ScrollView contentContainerStyle={[styles.body, { minHeight: height, paddingBottom: 20 + bottom }]}>
            <Image
              source={!showing ? NIGHT : dark ? DUSK : DAWN}
              accessible={false}
              resizeMode="stretch"
              style={{ position: 'absolute', width, height: top + stage + (showing ? 42 : 108) }}
            />
            <View pointerEvents="box-none" style={[styles.header, { top: top + 12 }]}>
              {button(showing && page === 'replay' ? 'Back to collection' : 'Back to Habits', close,
                showing ? <IconChevronLeft color={ink} size={19} strokeWidth={2} /> : (
                  <Svg width={20} height={20} viewBox="0 0 20 20">
                    <Path d="M4 4L16 16M4 16L16 4" stroke={ink} strokeWidth={2} strokeLinecap="round" />
                  </Svg>
                ))}
              {showing && button(sound ? 'Mute paper sounds' : 'Enable paper sounds', toggleSound, (
                <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap="round">
                  <Path d="M3 9H7L12 5V19L7 15H3Z" fill={ink} strokeLinejoin="round" />
                  <Path d={sound ? 'M16 9Q18 12 16 15M19 6Q24 12 19 18' : 'M16 9L22 15M22 9L16 15'} />
                </Svg>
              ))}
            </View>
            {showing ? (
              <>
                <View style={{ paddingTop: top + 18 }}>
                  <CraneReveal
                    key={replay}
                    date={date}
                    width={width}
                    height={stage}
                    progress={progress}
                    reduced={reduced}
                    onDip={() => sound && setDip((n) => n + 1)}
                  />
                </View>
                <Animated.View testID="perfect-day" style={[styles.info, copy]}>
                  <Text style={[styles.date, { color: muted }]}>{DAY.format(fromISODate(date))}</Text>
                  <Text accessibilityRole="header" style={[styles.title, { color: ink }]}>Perfect day</Text>
                  <Text style={[styles.caption, { color: muted }]}>
                    {count === 1 ? '1 habit complete' : `All ${count} habits complete`}
                  </Text>
                  <View style={styles.week}>
                    <CraneWeek habits={habits} index={index} date={date} today={today} />
                  </View>
                </Animated.View>
              </>
            ) : (
              <>
                <View style={[styles.month, { marginTop: top + 12 }]}>
                  {button('Previous month', () => setMonth(adjacentMonth(month, -1)),
                    <IconChevronLeft color={ink} size={15} />, month <= earliest.slice(0, 7))}
                  <Text style={styles.monthText}>{MONTH.format(fromISODate(month + '-01'))}</Text>
                  {button('Next month', () => setMonth(adjacentMonth(month, 1)),
                    <IconChevronRight color={ink} size={15} />, month >= today.slice(0, 7))}
                </View>
                {date ? (
                  <CraneMobile width={width} height={stage} dates={dates} selected={date} onSelect={choose} />
                ) : <View style={{ height: stage }} />}
                <View style={styles.info}>
                  {date && <Text accessibilityLiveRegion="polite" style={[styles.date, { color: '#ffdb8f' }]}>{DAY.format(fromISODate(date))}</Text>}
                  <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.title, { color: ink }]}>
                    {dates.length === 1 ? '1 crane' : dates.length + ' cranes'}
                  </Text>
                  <Text style={[styles.caption, { color: muted }]}>
                    {date ? 'One for each perfect day' : 'Complete all the habits due in a day to fold a crane.'}
                  </Text>
                </View>
              </>
            )}
            <View style={styles.actions}>
              {showing && !reduced && (
                <Pressable onPress={() => setReplay((v) => v + 1)} accessibilityRole="button" style={styles.replay}>
                  <Text style={[styles.actionText, { color: ink }]}>Replay fold</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => date ? setPage(showing ? 'collection' : 'replay') : onClose()}
                style={({ pressed }) => [styles.primary, { backgroundColor: ink, opacity: pressed ? 0.76 : 1 }]}
              >
                <Text style={[styles.actionText, { color: backgroundColor }]}>
                  {showing ? 'View collection' : !date ? 'Back to Habits' : reduced ? 'View day' : 'Replay fold'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </EscapeToClose>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: { position: 'absolute', inset: 0, backgroundColor: c.scrim, opacity: c.scrimOpacity },
  body: { justifyContent: 'space-between' },
  header: { position: 'absolute', left: 16, right: 16, zIndex: 2, flexDirection: 'row', justifyContent: 'space-between' },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#ffffff42' },
  month: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginLeft: 58, marginRight: 12, marginBottom: 14 },
  monthText: { fontFamily: fonts.sansSemiBold, fontSize: 17, color: '#fff5dc', textAlign: 'center', flexShrink: 1 },
  info: { alignItems: 'center', paddingHorizontal: 22, paddingVertical: 8, gap: 5 },
  title: { fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' }), fontSize: 41, letterSpacing: -1.6, textAlign: 'center' },
  caption: { fontFamily: fonts.sansRegular, fontSize: 16, textAlign: 'center' },
  date: { fontFamily: fonts.monoMedium, fontSize: 12, letterSpacing: 1.3, textAlign: 'center', textTransform: 'uppercase' },
  week: { alignSelf: 'stretch', marginTop: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', marginHorizontal: 20, gap: 10, marginTop: 10 },
  primary: { flexGrow: 1, paddingHorizontal: 16, minHeight: 52, justifyContent: 'center', borderRadius: 30 },
  replay: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 12 },
  actionText: { textAlign: 'center', fontSize: 16, fontFamily: fonts.sansSemiBold },
}));
