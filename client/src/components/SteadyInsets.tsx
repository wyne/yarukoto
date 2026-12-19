import React, { useContext, useRef } from 'react';
import { EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';

/** Less than a physical pixel on any screen. */
const TOLERANCE = 0.1;

const same = (a: EdgeInsets, b: EdgeInsets) =>
  Math.abs(a.top - b.top) < TOLERANCE &&
  Math.abs(a.right - b.right) < TOLERANCE &&
  Math.abs(a.bottom - b.bottom) < TOLERANCE &&
  Math.abs(a.left - b.left) < TOLERANCE;

/**
 * Passes the safe area on only when it has really moved.
 *
 * While a Mac window's height is dragged, the system reports the same title bar
 * with a different rounding error every few frames, and the provider compares
 * exactly. Every screen and the sidebar read the insets, so each of those
 * redrew all of them to arrive at the same layout.
 */
export default function SteadyInsets({ children }: { children: React.ReactNode }) {
  const insets = useContext(SafeAreaInsetsContext);
  const held = useRef(insets);
  if (!insets || !held.current || !same(insets, held.current)) held.current = insets;
  return <SafeAreaInsetsContext.Provider value={held.current}>{children}</SafeAreaInsetsContext.Provider>;
}
