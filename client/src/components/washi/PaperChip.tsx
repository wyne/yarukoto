import React from 'react';
import { StyleSheet, View } from 'react-native';
import Pressable from '../HoverPressable';
import { IconCheckBig } from '../../icons/Icons';
import { useColors, useScheme } from '../../theme/ThemeContext';
import { paperFor, paperInk } from '../../theme/papers';
import WashiPattern from './WashiPattern';

interface Props {
  color: string;
  active: boolean;
  size: number;
  onPress: () => void;
}

/**
 * One colour in a list's colour picker, shown as the paper it brings: a round
 * piece of the pattern with a drop of the colour itself, so it still reads as
 * choosing a colour.
 */
export default function PaperChip({ color, active, size, onPress }: Props) {
  const scheme = useScheme();
  const colors = useColors();
  const paper = paperFor(color);
  const dot = Math.round(size * 0.36);
  const label = paper ? `${paper.meaning} paper, ${paper.name}` : `Colour ${color}`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      style={{ width: size, height: size }}
    >
      {/* Outside the chip, so the chosen one stays the same size as the rest. */}
      {active && <View style={[styles.ring, { borderRadius: size / 2 + 4, borderColor: color }]} />}
      <View style={[styles.face, { borderRadius: size / 2, backgroundColor: color }]}>
        {paper && (
          <WashiPattern pattern={paper.pattern} ink={paperInk(color, scheme)} width={size} height={size} scale={size < 32 ? 0.4 : 0.55} />
        )}
        <View
          style={[
            styles.dot,
            { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color, borderColor: colors.surface },
          ]}
        >
          {active && <IconCheckBig size={Math.round(dot * 0.62)} color="#fff" strokeWidth={3} />}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2 },
  face: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
});
