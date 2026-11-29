import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '../theme/ThemeContext';

/**
 * The Mac's title bar, drawn as one strip across the window.
 *
 * The system bar is transparent: the window buttons and the title sit over
 * whatever the panes paint under them, so the band read as the top of the
 * sidebar on the left and the top of the list on the right, and the buttons
 * straddled the edge between them whenever the sidebar was collapsed. Painted
 * here in the sidebar's colour, the band is one piece, with a rule under it.
 *
 * Exactly the safe area's height, which every screen already pads its top by,
 * so it covers padding and nothing else. Touches pass through to the system bar.
 */
export default function MacTitleStrip() {
  const { top } = useSafeAreaInsets();
  const colors = useColors();
  if (top <= 0) return null;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.strip,
        { height: top, backgroundColor: colors.canvasBg, borderBottomColor: colors.border },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  strip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
