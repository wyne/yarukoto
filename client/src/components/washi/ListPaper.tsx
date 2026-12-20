import React, { memo } from 'react';
import { Platform, StyleSheet, View, ViewStyle } from 'react-native';
import { useColors, useScheme } from '../../theme/ThemeContext';
import { paperFor, paperInk } from '../../theme/papers';
import WashiPattern from './WashiPattern';

/** How far below the header the paper runs before it has faded into the page. */
export const PAPER_FADE = 28;

/**
 * A list's own paper, laid behind the top of its screen.
 *
 * It sits behind the header rather than above it, so the title, the buttons and
 * everything under them stay exactly where they are on a list without a paper.
 * It fades into the page before the first task, so no row is printed on.
 *
 * Renders nothing for a colour without a paper.
 */
export default memo(function ListPaper({ color, height }: { color: string; height: number }) {
  const scheme = useScheme();
  const colors = useColors();
  const paper = paperFor(color);
  if (!paper || height <= 0) return null;
  const ink = paperInk(color, scheme);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.paper, { height }]}
    >
      <WashiPattern pattern={paper.pattern} ink={ink} width="100%" height={height} />
      <View style={[StyleSheet.absoluteFill, fade(colors.screenBg)]} />
    </View>
  );
});

/** The paper at its strongest along the top, softened behind the title, and gone into the page by the bottom edge. */
function fade(page: string): ViewStyle {
  const gradient = `linear-gradient(to bottom, ${page}26 0%, ${page}A6 55%, ${page} 100%)`;
  return Platform.OS === 'web'
    ? ({ backgroundImage: gradient } as ViewStyle)
    : { experimental_backgroundImage: gradient };
}

const styles = StyleSheet.create({
  paper: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
});
