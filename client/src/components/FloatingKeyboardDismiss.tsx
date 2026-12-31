import React, { useEffect, useState } from 'react';
import { Keyboard, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import KeyboardDismissButton from './KeyboardDismissButton';

/**
 * The dismiss-keyboard button, riding on top of the iOS keyboard whichever field
 * has it. Lay it out along the bottom edge of the window.
 *
 * It follows the keyboard rather than being an input accessory, because an
 * accessory binds to a single field and the notes editor isn't one it can bind to.
 */
export default function FloatingKeyboardDismiss({ style }: { style?: StyleProp<ViewStyle> }) {
  const keyboard = useAnimatedKeyboard();
  const [visible, setVisible] = useState(false);
  const keyboardStyle = useAnimatedStyle(() => {
    const exitOffset = interpolate(keyboard.height.value, [0, 48], [80, 0], Extrapolation.CLAMP);
    return {
      transform: [{ translateY: -keyboard.height.value + exitOffset }],
    };
  });

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <Animated.View pointerEvents="box-none" style={[styles.row, style, keyboardStyle]}>
      {visible ? <KeyboardDismissButton /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    height: 56,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 8,
  },
});
