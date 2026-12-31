import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';
import NativeSheet from '../src/components/NativeSheet';

const mockDismiss = jest.fn();

jest.mock('@gorhom/bottom-sheet', () => {
  const React = require('react') as typeof import('react');
  const { View } = require('react-native') as typeof import('react-native');

  return {
    BottomSheetBackdrop: () => null,
    BottomSheetHandle: ({ children }: { children?: import('react').ReactNode }) =>
      React.createElement(View, null, children),
    // Dismisses as it unmounts, as the real one does.
    BottomSheetModal: React.forwardRef<
      unknown,
      { children?: import('react').ReactNode; onDismiss?: () => void }
    >(({ children, onDismiss }, ref) => {
      const latest = React.useRef(onDismiss);
      latest.current = onDismiss;
      React.useImperativeHandle(ref, () => ({
        present: () => undefined,
        dismiss: (config?: object) => {
          mockDismiss(config);
          latest.current?.();
        },
      }));
      React.useEffect(() => () => latest.current?.(), []);
      return React.createElement(View, { testID: 'bottom-sheet-modal', onDismiss } as object, children);
    }),
    BottomSheetScrollView: ({ children }: { children?: import('react').ReactNode }) =>
      React.createElement(View, null, children),
    BottomSheetView: ({ children }: { children?: import('react').ReactNode }) =>
      React.createElement(View, { testID: 'bottom-sheet-view' }, children),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 84, bottom: 34, left: 0 }),
}));
jest.mock('../src/components/SheetHeader', () => () => null);
jest.mock('../src/components/useSheetInsets', () => ({
  useSheetBottomPadding: () => 0,
}));
jest.mock('../src/theme/ThemeContext', () => ({
  useColors: () => ({ scrimOpacity: 0.5 }),
  useScheme: () => 'light',
  useTextScale: () => 1,
}));

function renderSheet(snapPoints?: string[]) {
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(
      <NativeSheet visible={false} onClose={() => undefined} snapPoints={snapPoints}>
        <Text>Body</Text>
      </NativeSheet>
    );
  });
  return renderer!;
}

describe('NativeSheet body layout', () => {
  it('uses a regular flex container for a fixed-detent sheet', () => {
    const sheet = renderSheet(['92%']);

    expect(sheet.root.findAllByProps({ testID: 'bottom-sheet-view' })).toHaveLength(0);
    expect(
      sheet.root.findAll((node) => StyleSheet.flatten(node.props.style)?.flex === 1).length
    ).toBeGreaterThan(0);
  });

  it('keeps BottomSheetView for a dynamically-sized sheet', () => {
    const sheet = renderSheet();

    expect(sheet.root.findAllByProps({ testID: 'bottom-sheet-view' }).length).toBeGreaterThan(0);
  });

  it('keeps its body out of the side insets', () => {
    const sheet = renderSheet(['92%']);

    expect(
      sheet.root.findAll((node) => StyleSheet.flatten(node.props.style)?.marginRight === 84).length
    ).toBeGreaterThan(0);
  });
});

describe('NativeSheet closing', () => {
  function renderOpen(onClose: () => void) {
    let renderer: ReactTestRenderer;
    act(() => {
      renderer = create(
        <NativeSheet visible onClose={onClose} snapPoints={['92%']}>
          <Text>Body</Text>
        </NativeSheet>
      );
    });
    return renderer!;
  }

  it('reports a dismissal', () => {
    const onClose = jest.fn();
    const sheet = renderOpen(onClose);
    act(() => sheet.root.findAllByProps({ testID: 'bottom-sheet-modal' })[0].props.onDismiss());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when the layout takes it down', () => {
    const onClose = jest.fn();
    const sheet = renderOpen(onClose);
    act(() => sheet.unmount());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is gone at once when the layout takes it down, with no animation to interrupt', () => {
    const sheet = renderOpen(() => undefined);
    mockDismiss.mockClear();
    act(() => sheet.unmount());
    expect(mockDismiss).toHaveBeenCalledWith({ duration: 0 });
  });

  it('leaves a sheet that was never opened alone', () => {
    const sheet = renderSheet(['92%']);
    mockDismiss.mockClear();
    act(() => sheet.unmount());
    expect(mockDismiss).not.toHaveBeenCalled();
  });
});
