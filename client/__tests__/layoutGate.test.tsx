import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { Dimensions, Text } from 'react-native';
import LayoutGate from '../src/components/LayoutGate';

let mockInsets = { top: 0, right: 84, bottom: 34, left: 0 };

jest.mock('../modules/layout-gate', () => {
  const React = require('react') as typeof import('react');
  const { View } = require('react-native') as typeof import('react-native');
  return {
    NativeLayoutGate: (props: object) => React.createElement(View, { testID: 'gate', ...props }),
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockInsets }));
jest.mock('../src/navigation/SidebarContext', () => ({ WIDE_BREAKPOINT: 900 }));
jest.mock('../src/theme/ThemeContext', () => ({ useColors: () => ({ screenBg: '#fff' }) }));

const resize = (width: number) =>
  act(() => {
    const size = { width, height: 678, scale: 3, fontScale: 1 };
    Dimensions.set({ window: size, screen: size });
  });

describe('LayoutGate', () => {
  let renderer: ReactTestRenderer;
  const tree = () => (
    <LayoutGate>
      <Text>App</Text>
    </LayoutGate>
  );
  const settledWidth = () => renderer.root.findAllByProps({ testID: 'gate' })[0].props.settledWidth;

  beforeEach(() => {
    jest.useFakeTimers();
    resize(466);
    act(() => {
      renderer = create(tree());
    });
  });
  afterEach(() => {
    act(() => renderer.unmount());
    jest.useRealTimers();
  });

  it('starts settled, so the app is never held back as it opens', () => {
    expect(settledWidth()).toBe(466);
  });

  it('reports a new width only once its layout has had time to settle', () => {
    resize(951);
    expect(settledWidth()).toBe(466);
    act(() => jest.advanceTimersByTime(300));
    expect(settledWidth()).toBe(951);
  });

  it('waits again when the safe area arrives after the size', () => {
    resize(951);
    act(() => jest.advanceTimersByTime(200));
    mockInsets = { ...mockInsets, bottom: 0 };
    act(() => renderer.update(tree()));
    act(() => jest.advanceTimersByTime(200));
    expect(settledWidth()).toBe(466);
    act(() => jest.advanceTimersByTime(60));
    expect(settledWidth()).toBe(951);
  });
});
