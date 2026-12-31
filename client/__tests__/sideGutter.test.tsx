import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { InSideGutter, SideGutterProvider, useSideGutter } from '../src/components/SideGutter';
import { hasSideGutter } from '../src/navigation/nativeTabBarLayout';

const FOLDED = { top: 0, left: 0, right: 84, bottom: 34 };
const PORTRAIT = { top: 82, left: 0, right: 0, bottom: 34 };

function Button({ label }: { label: string }) {
  const gutter = useSideGutter();
  return gutter ? <InSideGutter><Text>{label}</Text></InSideGutter> : null;
}

const app = (screens: React.ReactNode, { insets = FOLDED, wide = false } = {}) => (
  <SafeAreaInsetsContext.Provider value={insets}>
    <SideGutterProvider wide={wide}>{screens}</SideGutterProvider>
  </SafeAreaInsetsContext.Provider>
);

const labels = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((t) => t.props.children);

const bottom = (tree: ReactTestRenderer) =>
  StyleSheet.flatten(tree.root.find((n) => typeof n.type === 'string' && n.props.pointerEvents === 'box-none').props.style).bottom;

describe('side gutter', () => {
  it('is only a strip wide enough for a button, on the right alone', () => {
    expect(hasSideGutter({ left: 0, right: 84 })).toBe(true);
    expect(hasSideGutter({ left: 0, right: 0 })).toBe(false);
    expect(hasSideGutter({ left: 62, right: 62 })).toBe(false);
  });

  it('shows the button of the screen in front, and clears it when the screen leaves', () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = create(app(<Button key="a" label="a" />)); });
    expect(labels(tree)).toEqual(['a']);
    act(() => tree.update(app(<Button key="b" label="b" />)));
    expect(labels(tree)).toEqual(['b']);
    act(() => tree.update(app(null)));
    expect(labels(tree)).toEqual([]);
  });

  it('stands above the tab bar when folded and at the bottom when open', () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = create(app(<Button label="a" />)); });
    const folded = bottom(tree);
    act(() => tree.update(app(<Button label="a" />, { wide: true })));
    expect(folded).toBeGreaterThan(bottom(tree) as number);
  });

  it('shows nothing where there is no gutter', () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = create(app(<Button label="a" />, { insets: PORTRAIT })); });
    expect(labels(tree)).toEqual([]);
  });
});
