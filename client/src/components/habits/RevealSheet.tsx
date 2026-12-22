import React, { useState } from 'react';
import { Platform, ViewStyle } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

interface Props {
  enabled: boolean;
  onDismiss: () => void;
  style: ViewStyle;
  contentContainerStyle: ViewStyle[];
  children: React.ReactNode;
}

/** Let the scroll view handle overflow on short screens. Only a downward
 * drag that starts at the top can take the whole reveal with it. */
export default function RevealSheet({ enabled, onDismiss, style, contentContainerStyle, children }: Props) {
  const reduced = useReducedMotion();
  const drag = useSharedValue(0);
  const offset = useSharedValue(0);
  const atTop = useSharedValue(true);
  const [scrolled, setScrolled] = useState(false);
  const scroll = Gesture.Native();
  const pull = Gesture.Pan()
    .enabled(enabled)
    .simultaneousWithExternalGesture(scroll)
    .activeOffsetY(8)
    .failOffsetY(-8)
    .failOffsetX([-20, 20])
    .onBegin(() => {
      atTop.value = offset.value <= 0;
    })
    .onUpdate(({ translationY }) => {
      if (atTop.value && !reduced) drag.value = Math.max(0, translationY);
    })
    .onFinalize(({ translationY, velocityY }, success) => {
      if (success && atTop.value && (translationY > 80 || (translationY > 24 && velocityY > 750))) {
        scheduleOnRN(onDismiss);
      } else if (drag.value > 0) {
        drag.value = withSpring(0, { damping: 24, stiffness: 260 });
      }
    });
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }));

  return (
    <GestureHandlerRootView style={{ width: style.width, height: style.height }}>
      <GestureDetector gesture={pull} touchAction={enabled && !scrolled ? 'pan-down' : 'auto'}>
        <Animated.View style={[style, motion]}>
          <GestureDetector gesture={scroll} touchAction="auto">
            <Animated.ScrollView
              bounces={!enabled}
              contentContainerStyle={contentContainerStyle}
              onScroll={(e) => {
                const y = e.nativeEvent.contentOffset.y;
                offset.value = y;
                if (Platform.OS === 'web' && enabled) setScrolled(y > 0);
              }}
              scrollEventThrottle={16}
            >
              {children}
            </Animated.ScrollView>
          </GestureDetector>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
