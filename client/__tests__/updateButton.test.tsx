import React from 'react';
import { Text } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';

let mockPending: string | null = null;
let mockListener: (() => void) | null = null;
const mockCheck = jest.fn(async () => {});

jest.mock('../src/components/HoverPressable', () => 'Pressable');
jest.mock('../src/theme/styles', () => ({ makeStyles: () => () => ({}) }));
jest.mock('../src/theme/ThemeContext', () => ({
  useColors: () => ({ accentTintBg: '#eef' }),
  useAccent: () => '#4A7BF7',
}));
jest.mock('../src/data/platform', () => ({ DESKTOP_APP: true, MAC: true, WINDOWS_APP: false }));
jest.mock('../src/data/confirm', () => ({ confirmAsync: jest.fn(), notify: jest.fn() }));
jest.mock('../src/data/links', () => ({ openLink: jest.fn() }));
jest.mock('../modules/mac-updater/src/MacUpdater', () => ({
  __esModule: true,
  default: {
    isAvailable: () => true,
    getPendingVersion: () => mockPending,
    checkForUpdates: () => mockCheck(),
    addListener: (_event: string, listener: () => void) => {
      mockListener = listener;
      return { remove: () => (mockListener = null) };
    },
  },
}));

import { SidebarUpdateButton, UpdateDot } from '../src/components/UpdateButton';

function render(element: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(element);
  });
  return tree;
}

describe('the sidebar Update button', () => {
  beforeEach(() => {
    mockPending = null;
    mockCheck.mockClear();
  });

  test('stays out of the footer while no update is waiting', () => {
    expect(render(<SidebarUpdateButton />).toJSON()).toBeNull();
    expect(render(<UpdateDot />).toJSON()).toBeNull();
  });

  test('appears when a scheduled check finds one, and opens the updater', async () => {
    const tree = render(<SidebarUpdateButton />);
    expect(tree.toJSON()).toBeNull();

    mockPending = '1.12.0';
    act(() => mockListener?.());
    const button = tree.root.findByProps({ accessibilityLabel: 'Update to Yarukoto 1.12.0' });
    expect(tree.root.findByType(Text).props.children).toBe('Update');

    await act(async () => button.props.onPress());
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  test('leaves once the update is installed or skipped', () => {
    mockPending = '1.12.0';
    const tree = render(<SidebarUpdateButton />);
    expect(tree.toJSON()).not.toBeNull();
    mockPending = null;
    act(() => mockListener?.());
    expect(tree.toJSON()).toBeNull();
  });
});
