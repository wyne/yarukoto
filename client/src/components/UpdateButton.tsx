import React from 'react';
import { Text, View } from 'react-native';
import Pressable from './HoverPressable';
import { checkForAppUpdatesInteractively, usePendingUpdate } from '../data/appUpdates';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useAccent, useColors } from '../theme/ThemeContext';

const install = () => void checkForAppUpdatesInteractively();

/**
 * Update, beside the settings gear at the foot of the sidebar, while the Mac has
 * an update waiting. Pressing it opens the updater's window, which shows what's
 * new and installs it. Nothing at all when no update is waiting.
 */
export function SidebarUpdateButton() {
  const version = usePendingUpdate();
  const styles = useStyles();
  const accent = useAccent();
  const colors = useColors();
  if (!version) return null;
  return (
    <Pressable
      onPress={install}
      style={(state) => [
        styles.pill,
        {
          borderColor: accent,
          backgroundColor: (state as { hovered?: boolean }).hovered ? colors.accentTintBg : 'transparent',
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Update to Yarukoto ${version}`}
    >
      <Text style={[styles.pillText, { color: accent }]}>Update</Text>
    </Pressable>
  );
}

/**
 * The same news on the gear, in a sidebar folded to a rail, where there's no room
 * for the button. Settings opens on the card that installs it.
 */
export function UpdateDot() {
  const version = usePendingUpdate();
  const styles = useStyles();
  const accent = useAccent();
  if (!version) return null;
  return <View style={[styles.dot, { backgroundColor: accent }]} pointerEvents="none" />;
}

const useStyles = makeStyles((c) => ({
  pill: {
    height: 22,
    paddingHorizontal: 9,
    borderRadius: 11,
    borderWidth: 1,
    justifyContent: 'center',
  },
  pillText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
  },
  dot: {
    position: 'absolute',
    top: -3,
    right: -4,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: c.screenBg,
  },
}));
