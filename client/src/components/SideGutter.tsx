import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasSideGutter, sideGutterControlBottom } from '../navigation/nativeTabBarLayout';

type Show = (owner: object, node: React.ReactNode) => void;

const GutterContext = createContext(false);
const ShowContext = createContext<Show>(() => undefined);

/** Whether the window has a strip down its right side with room for a floating button. */
export const useSideGutter = () => useContext(GutterContext);

/**
 * Lets a screen put its floating button in the strip an iPhone Duo keeps clear
 * down its right side, where it covers none of the list.
 *
 * Drawn here rather than by the screen because the strip isn't always the
 * screen's: beside an open task it belongs to the task's column.
 */
export function SideGutterProvider({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const gutter = hasSideGutter(insets);
  const [shown, setShown] = useState<{ owner: object; node: React.ReactNode } | null>(null);
  const show = useMemo<Show>(
    () => (owner, node) =>
      setShown((current) => {
        if (node) return { owner, node };
        // The next screen may have put its own button up before this one left.
        return current?.owner === owner ? null : current;
      }),
    []
  );

  return (
    <GutterContext.Provider value={gutter}>
      <ShowContext.Provider value={show}>
        {children}
        {gutter && shown && (
          <View style={[styles.anchor, { bottom: sideGutterControlBottom(wide) }]} pointerEvents="box-none">
            {shown.node}
          </View>
        )}
      </ShowContext.Provider>
    </GutterContext.Provider>
  );
}

/** Shows its children in the side gutter for as long as it is mounted. */
export function InSideGutter({ children }: { children: React.ReactNode }) {
  const show = useContext(ShowContext);
  const owner = useRef({}).current;
  useLayoutEffect(() => show(owner, children), [show, owner, children]);
  useEffect(() => () => show(owner, null), [show, owner]);
  return null;
}

const styles = StyleSheet.create({
  // In line with the tab bar's own center.
  anchor: { position: 'absolute', right: 20 },
});
