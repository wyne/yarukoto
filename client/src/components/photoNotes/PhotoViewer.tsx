import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { exportPhoto } from '../../data/exportPhoto';
import { describePhoto, photoDetails } from '../../data/photoDetails';
import { MAC } from '../../data/platform';
import { IconDownload } from '../../icons/Icons';
import { fonts } from '../../theme/typography';
import EscapeToClose from '../EscapeToClose';
import Pressable from '../HoverPressable';
import { useWindowSizeWhile } from '../useWindowSelector';

export interface ViewedPhoto {
  id: string;
  jpeg: string;
}

interface Props {
  photo: ViewedPhoto | null;
  onClose: () => void;
}

const EXPORT_LABEL = Platform.OS === 'web' ? 'Download' : Platform.OS === 'ios' && !MAC ? 'Share' : 'Save…';
const BAR = 56;
const EDGE = 16;
const MAX_ZOOM = 5;
const INK = '#ffffff';

/** A note's photo over the whole window, with its details and a way to save it. */
export default function PhotoViewer({ photo, onClose }: Props) {
  // The photo stays up while the viewer fades away.
  const last = useRef(photo);
  if (photo) last.current = photo;
  return last.current ? <Viewer photo={last.current} visible={!!photo} onClose={onClose} /> : null;
}

function Viewer({ photo, visible, onClose }: { photo: ViewedPhoto; visible: boolean; onClose: () => void }) {
  const window = useWindowSizeWhile(visible);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const details = useMemo(() => photoDetails(photo.jpeg), [photo]);

  const room = {
    width: window.width - EDGE * 2,
    height: window.height - insets.top - insets.bottom - BAR * 2 - EDGE * 2,
  };
  const natural = details ?? room;
  // A small photo grows too, but not until it is a blur.
  const fit = Math.max(0, Math.min(room.width / natural.width, room.height / natural.height, 2));
  const width = natural.width * fit;
  const height = natural.height * fit;

  const zoom = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const start = useSharedValue({ zoom: 1, x: 0, y: 0 });
  useEffect(() => {
    if (!visible) return;
    setFailed(false);
    zoom.value = 1;
    x.value = 0;
    y.value = 0;
  }, [visible, photo, zoom, x, y]);

  const duration = reduced ? 0 : 180;
  const limit = (value: number, size: number, scale: number) => {
    'worklet';
    const most = (size * (scale - 1)) / 2;
    return Math.min(most, Math.max(-most, value));
  };
  const begin = () => {
    'worklet';
    start.value = { zoom: zoom.value, x: x.value, y: y.value };
  };
  const settle = () => {
    'worklet';
    x.value = withTiming(limit(x.value, width, zoom.value), { duration });
    y.value = withTiming(limit(y.value, height, zoom.value), { duration });
  };
  const pinch = Gesture.Pinch()
    .onStart(begin)
    .onUpdate(e => { zoom.value = Math.min(MAX_ZOOM, Math.max(1, start.value.zoom * e.scale)); })
    .onEnd(settle);
  const pan = Gesture.Pan()
    .averageTouches(true)
    .minDistance(6)
    .onStart(begin)
    .onUpdate(e => {
      // Unzoomed, a photo only follows a pull down, which puts it away.
      if (zoom.value > 1) x.value = start.value.x + e.translationX;
      y.value = zoom.value > 1 ? start.value.y + e.translationY : Math.max(0, e.translationY);
    })
    .onEnd(e => {
      if (zoom.value <= 1 && e.translationY > 100) scheduleOnRN(onClose);
      else settle();
    });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd(e => {
    const next = zoom.value > 1 ? 1 : 2.5;
    zoom.value = withTiming(next, { duration });
    // Zoom toward the spot that was tapped.
    x.value = withTiming(next > 1 ? limit((width / 2 - e.x) * (next - 1), width, next) : 0, { duration });
    y.value = withTiming(next > 1 ? limit((height / 2 - e.y) * (next - 1), height, next) : 0, { duration });
  });
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: zoom.value }],
  }));

  const save = () => {
    setFailed(false);
    exportPhoto(photo.jpeg, `photo-${photo.id.slice(0, 8)}.jpg`).catch(() => setFailed(true));
  };

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType={reduced ? 'none' : 'fade'} onRequestClose={onClose}>
      <EscapeToClose active={visible} onEscape={onClose} inModal style={styles.fill}>
        <GestureHandlerRootView style={[styles.fill, styles.root]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close photo" />
          <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
            <Animated.View style={[{ width, height }, motion]}>
              <Image
                source={{ uri: `data:image/jpeg;base64,${photo.jpeg}` }}
                style={styles.fill}
                resizeMode="contain"
                accessibilityLabel="Photo"
              />
            </Animated.View>
          </GestureDetector>
          <View style={[styles.bar, { top: insets.top, left: insets.left, right: insets.right, justifyContent: 'flex-end' }]} pointerEvents="box-none">
            <Button label="Close" onPress={onClose} />
          </View>
          <View style={[styles.bar, { bottom: insets.bottom, left: insets.left, right: insets.right }]} pointerEvents="box-none">
            <Text style={styles.details} numberOfLines={1} accessibilityLiveRegion="polite">
              {failed ? 'Couldn’t save the photo. Try again.' : details ? describePhoto(details) : 'JPEG'}
            </Text>
            <Button label={EXPORT_LABEL} icon onPress={save} />
          </View>
        </GestureHandlerRootView>
      </EscapeToClose>
    </Modal>
  );
}

function Button({ label, icon, onPress }: { label: string; icon?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={icon ? `${label.replace('…', '')} photo` : label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.button, (pressed || hovered) && styles.buttonActive,
      ]}
    >
      {icon && <IconDownload size={16} color={INK} />}
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

// The same in both themes: a photo is judged against black.
const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.92)' },
  bar: {
    position: 'absolute', left: 0, right: 0, height: BAR, paddingHorizontal: EDGE,
    flexDirection: 'row', alignItems: 'center', gap: 12,
  },
  details: { flex: 1, color: 'rgba(255,255,255,0.8)', fontFamily: fonts.sansRegular, fontSize: 13 },
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 13, borderRadius: 17,
    backgroundColor: 'rgba(60,60,60,0.8)',
  },
  buttonActive: { backgroundColor: 'rgba(100,100,100,0.9)' },
  buttonText: { color: INK, fontFamily: fonts.sansMedium, fontSize: 13.5 },
});
