import React, { memo } from 'react';
import { Image, ImageSourcePropType, StyleSheet, View } from 'react-native';
import Animated, { SharedValue, useAnimatedStyle, useReducedMotion, withSpring } from 'react-native-reanimated';
import { useScheme } from '../../theme/ThemeContext';

type Props = { inset: number; scroll: SharedValue<number> };

/** The lake stays below the last row, filling the foot of short sidebars. */
export default memo(function SidebarCranes({ inset, scroll }: Props) {
  const night = useScheme() === 'dark';
  return (
    <View
      testID="sidebar-cranes"
      aria-hidden
      pointerEvents="none"
      style={[styles.scene, { marginHorizontal: -inset }]}
    >
      <Image
        source={night ? require('../../../assets/cranes/sidebar-night.jpg') : require('../../../assets/cranes/sidebar-day.jpg')}
        style={styles.lake}
      />
      <Strand scroll={scroll} length={94} source={require('../../../assets/cranes/jade.png')} />
      <Strand scroll={scroll} length={64} source={require('../../../assets/cranes/rose.png')} />
      <Strand scroll={scroll} length={116} source={require('../../../assets/cranes/iris.png')} />
    </View>
  );
});

function Strand({ scroll, length, source }: Pick<Props, 'scroll'> & { length: number; source: ImageSourcePropType }) {
  const reduced = useReducedMotion();
  // The different lengths fall out of step as the list moves. The springs
  // settle when scrolling stops, leaving no animation running offscreen.
  const sway = useAnimatedStyle(() => {
    if (reduced) return { transform: [{ rotate: '0deg' }] };
    const angle = Math.sin(scroll.value / length) * 4;
    return { transform: [{ rotate: withSpring(`${angle}deg`, { damping: 5, stiffness: 32 }) }] };
  });
  return (
    <Animated.View style={[styles.strand, { height: length }, sway]}>
      <View style={styles.thread} />
      <View style={[styles.bead, styles.small]} />
      <View style={styles.bead} />
      <Image source={source} style={styles.crane} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scene: {
    marginTop: 'auto',
    height: 224,
    overflow: 'hidden',
    flexDirection: 'row',
    paddingHorizontal: '6%',
  },
  lake: { position: 'absolute', top: 0, width: 360, height: 224, left: '50%', marginLeft: -180 },
  strand: { flex: 1, alignItems: 'center', transformOrigin: 'top center' },
  thread: { width: 1, flex: 1, marginTop: 6, backgroundColor: '#D4A35899' },
  bead: { position: 'absolute', bottom: 17, width: 5, height: 5, borderRadius: 3, backgroundColor: '#D4A358' },
  small: { bottom: 26, width: 3, height: 3 },
  crane: { position: 'absolute', bottom: -26, width: 54, height: 54 },
});
