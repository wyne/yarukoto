import React, { useMemo, useState } from 'react';
import { makeStyles } from '../theme/styles';
import { Pressable, StyleSheet, View } from 'react-native';
import ThemedGlassView from './ThemedGlassView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { useAccent } from '../theme/ThemeContext';
import { PANE_MAX_WIDTH, useSidebar } from '../navigation/SidebarContext';
import { nativeFloatingControlBottom } from '../navigation/nativeTabBarLayout';
import { LIQUID_GLASS } from '../data/platform';
import { QuickAddDefaults } from '../data/TaskContext';
import { InSideGutter, useSideGutter } from './SideGutter';
import TaskComposerSheet from './TaskComposerSheet';
import { useLazyMount } from './lazyMount';
import { IconPlusBig } from '../icons/Icons';

interface Props {
  /** What the view contributes to a new task — list, tag or date scope. */
  defaults?: QuickAddDefaults;
  contextLabel?: string;
  /**
   * Take the button off the screen. Selection mode puts its own bar at the
   * bottom, and a calendar drag wants the corner clear.
   */
  hidden?: boolean;
  /** Called with each task the composer adds. */
  onAdded?: (taskId: string) => void;
}

/**
 * The native task-entry point: a floating button that opens the composer.
 *
 * Owns the composer's open state so a screen mounts one element. Web keeps the
 * pinned QuickAddBar instead — a keyboard-driven session wants a field it can
 * type into without a tap first.
 */
export default function AddTaskFab({ defaults, contextLabel, hidden, onAdded }: Props) {
  const styles = useStyles();
  const accent = useAccent();
  const insets = useSafeAreaInsets();
  const { wide } = useSidebar();
  const gutter = useSideGutter();
  const focused = useIsFocused();
  const [open, setOpen] = useState(false);
  // Built on the first tap of the button rather than with every screen. See
  // `useLazyMount`.
  const composerMounted = useLazyMount(open);

  const button = useMemo(
    () => (
      <Pressable onPress={() => setOpen(true)} accessibilityLabel="New task">
        {LIQUID_GLASS ? (
          // Tinted rather than clear: the button is the one thing on the
          // screen that has to stay findable while the list scrolls under it,
          // and the accent is what makes it findable.
          <ThemedGlassView style={styles.fab} tintColor={accent} isInteractive>
            <IconPlusBig size={24} color="#fff" strokeWidth={2.2} />
          </ThemedGlassView>
        ) : (
          <View style={[styles.fab, styles.fabFlat, { backgroundColor: accent }]}>
            <IconPlusBig size={24} color="#fff" strokeWidth={2.2} />
          </View>
        )}
      </Pressable>
    ),
    [styles, accent]
  );

  return (
    <>
      {/* One gutter for every tab, so only the screen in front may use it. */}
      {!hidden && gutter && focused && <InSideGutter>{button}</InSideGutter>}
      {!hidden && !gutter && (
        // Capped to the same width the screens cap their content at, so on a wide
        // window the button tracks the right edge of the list rather than drifting
        // out into the dead space beside it.
        <View
          style={[
            styles.anchor,
            { bottom: wide ? insets.bottom + 20 : nativeFloatingControlBottom(insets) },
          ]}
          pointerEvents="box-none"
        >
          {button}
        </View>
      )}

      {composerMounted && (
        <TaskComposerSheet
          visible={open}
          onClose={() => setOpen(false)}
          defaults={defaults}
          contextLabel={contextLabel}
          onAdded={onAdded}
        />
      )}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  anchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    maxWidth: PANE_MAX_WIDTH,
    alignItems: 'flex-end',
    paddingRight: 20,
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** Glass lifts itself off the background; a flat disc needs the shadow to. */
  fabFlat: {
    shadowColor: c.shadow,
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
}));
