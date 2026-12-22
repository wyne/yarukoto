import React from 'react';
import { Image, ImageSourcePropType, Text, View } from 'react-native';
import { LIST_COLORS } from '../theme/colors';
import { makeStyles } from '../theme/styles';
import { useHoverBg } from '../theme/hover';
import { fonts } from '../theme/typography';
import { IconCheckBig } from '../icons/Icons';
import Pressable from './HoverPressable';

type Paper = { name: string; print: ImageSourcePropType; sample: ImageSourcePropType };

// The colour is the synced identity. Reordering the picker must never change a list's paper.
const papers: Record<(typeof LIST_COLORS)[number], Paper> = {
  '#2E62D9': {
    name: 'River',
    print: require('../../assets/washi/river.jpg'),
    sample: require('../../assets/washi/river-sample.jpg'),
  },
  '#0E8A8A': {
    name: 'Jade',
    print: require('../../assets/washi/jade.jpg'),
    sample: require('../../assets/washi/jade-sample.jpg'),
  },
  '#1E7A3C': {
    name: 'Pine',
    print: require('../../assets/washi/pine.jpg'),
    sample: require('../../assets/washi/pine-sample.jpg'),
  },
  '#DB8A00': {
    name: 'Ginkgo',
    print: require('../../assets/washi/ginkgo.jpg'),
    sample: require('../../assets/washi/ginkgo-sample.jpg'),
  },
  '#C22B23': {
    name: 'Clay',
    print: require('../../assets/washi/clay.jpg'),
    sample: require('../../assets/washi/clay-sample.jpg'),
  },
  '#C2317F': {
    name: 'Plum',
    print: require('../../assets/washi/plum.jpg'),
    sample: require('../../assets/washi/plum-sample.jpg'),
  },
  '#8A5FD6': {
    name: 'Iris',
    print: require('../../assets/washi/iris.jpg'),
    sample: require('../../assets/washi/iris-sample.jpg'),
  },
  '#55554F': {
    name: 'Ink',
    print: require('../../assets/washi/ink.jpg'),
    sample: require('../../assets/washi/ink-sample.jpg'),
  },
};

// A custom colour from an import stays solid until the user picks a print.
export function paperForColor(color: string): Paper | undefined {
  return papers[color.toUpperCase() as keyof typeof papers];
}

export function ListMarker({ color }: { color: string }) {
  const paper = paperForColor(color);
  const styles = useStyles();
  return (
    <View style={[styles.marker, { backgroundColor: color }]} aria-hidden>
      {paper && <Image source={paper.sample} style={styles.markerPrint} />}
    </View>
  );
}

interface ChoicesProps {
  color: string;
  onSelect: (color: string) => void;
  /** Eight across on a wide header, four across in a menu or on a phone. */
  singleRow?: boolean;
}

export function PaperChoices({ color, onSelect, singleRow }: ChoicesProps) {
  const styles = useStyles();
  const hoverBg = useHoverBg();
  return (
    <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Washi paper">
      {LIST_COLORS.map((key) => {
        const paper = papers[key];
        const selected = key === color.toUpperCase();
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityLabel={`Use ${paper.name} paper`}
            aria-checked={selected}
            onPress={() => { if (!selected) onSelect(key); }}
            style={hoverBg([styles.choice, { width: singleRow ? '12.5%' : '25%' }])}
          >
            <View style={[styles.ring, selected && styles.selected]}>
              <View style={[styles.swatch, { backgroundColor: key }]}>
                <Image source={paper.sample} style={styles.swatchPrint} />
                {selected && (
                  <View style={styles.check}>
                    <IconCheckBig size={14} color="#222" strokeWidth={2.6} />
                  </View>
                )}
              </View>
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.name, selected && styles.activeName]}>
              {paper.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  marker: { width: 16, height: 16, borderRadius: 4, overflow: 'hidden' },
  markerPrint: { width: 16, height: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  choice: { alignItems: 'center', padding: 3, borderRadius: 8 },
  ring: { width: '100%', borderWidth: 2, borderColor: 'transparent', padding: 2, borderRadius: 9 },
  selected: { borderColor: c.textPrimary },
  swatch: { height: 40, borderRadius: 5, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  swatchPrint: { position: 'absolute', width: '100%', height: '100%' },
  check: { padding: 3, borderRadius: 10, backgroundColor: '#fff' },
  name: { color: c.textSecondary, fontSize: 12, fontFamily: fonts.sansRegular },
  activeName: { color: c.textPrimary, fontFamily: fonts.sansSemiBold },
}));
