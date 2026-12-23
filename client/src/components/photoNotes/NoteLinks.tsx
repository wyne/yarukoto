import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { noteLinks, openSafeLink } from '../../data/noteLinks';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { fonts } from '../../theme/typography';
import Pressable from '../HoverPressable';

/** Opens a note's links while its text stays editable, where a tap places the caret. */
export default function NoteLinks({ value }: { value: string }) {
  const c = useColors();
  const accent = useAccent();
  const links = useMemo(() => noteLinks(value), [value]);
  if (!links.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 6 }}>
      {links.map(({ label, url }) => (
        <Pressable
          key={url}
          accessibilityRole="link"
          accessibilityLabel={`Open ${label}`}
          onPress={() => openSafeLink(url)}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
            maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8,
            backgroundColor: c.chipBg, opacity: pressed || hovered ? 0.7 : 1,
          })}
        >
          <Text numberOfLines={1} style={{ color: accent, fontSize: 13, fontFamily: fonts.sansMedium }}>
            {`${label} ↗`}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
