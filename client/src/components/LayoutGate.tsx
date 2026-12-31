import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeLayoutGate } from '../../modules/layout-gate';
import { WIDE_BREAKPOINT } from '../navigation/SidebarContext';
import { useColors } from '../theme/ThemeContext';
import { useWindowSelector } from './useWindowSelector';

/**
 * Long enough after the new layout is in for its rows to be measured and placed,
 * and for a sheet to be taken down or put in place. The screen is still brightening then.
 */
const SETTLE_MS = 240;

/**
 * Shows the app only once it has its new shape when the window crosses the wide
 * breakpoint, as an iPhone Duo does each time it folds or unfolds.
 *
 * The native half covers the app as the size changes; this half says when the
 * layout for that size has settled. The size and the safe area arrive
 * separately, so the wait starts again if either moves.
 */
export default function LayoutGate({ children }: { children: React.ReactNode }) {
  if (!NativeLayoutGate) return <>{children}</>;
  return <Gate>{children}</Gate>;
}

function Gate({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const width = useWindowSelector((window) => window.width);
  const [settledWidth, setSettledWidth] = useState(width);

  useEffect(() => {
    const timer = setTimeout(() => setSettledWidth(width), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [width, insets]);

  const Native = NativeLayoutGate!;
  return (
    <Native
      style={styles.fill}
      coverColor={colors.screenBg}
      breakpoint={WIDE_BREAKPOINT}
      settledWidth={settledWidth}
    >
      {children}
    </Native>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
