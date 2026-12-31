import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { androidMenuTabButton } from '../src/navigation/AndroidMenuTabButton';
import { setTodayDays } from '../src/data/todayDays';

const mockNavigate = jest.fn();
const mockShow = jest.fn();
let mockRoute = 'ListsTab';
let mockDays = 3;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useRoute: () => ({ name: mockRoute }),
}));
jest.mock('@react-navigation/elements', () => ({ PlatformPressable: 'TabButton' }));
jest.mock('../src/components/NativeMenu', () => {
  const React = jest.requireActual('react');
  return ({ ref, ...props }: { ref: React.Ref<{ show: () => void }> }) => {
    React.useImperativeHandle(ref, () => ({ show: mockShow }));
    return React.createElement('Menu', props);
  };
});
jest.mock('../src/data/storage', () => ({
  TODAY_DAYS_OPTIONS: [1, 2, 3, 7],
  loadTodayDays: () => mockDays,
  saveTodayDays: (days: number) => { mockDays = days; },
}));

function renderTab(name: string) {
  mockRoute = name;
  const onPress = jest.fn();
  const onLongPress = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(androidMenuTabButton({ children: null, onPress, onLongPress }));
  });
  const button = tree.root.findByType('TabButton' as never).props;
  const menu = () => tree.root.findByType('Menu' as never).props;
  return {
    button, menu, onPress, onLongPress,
    select: (event: string) => act(() => { menu().onPressAction({ nativeEvent: { event } }); }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('holding Lists opens the menu without switching tabs and a normal tap still works', () => {
  const tab = renderTab('ListsTab');
  tab.button.onLongPress({});
  expect(mockShow).toHaveBeenCalledTimes(1);
  expect(tab.onLongPress).toHaveBeenCalledTimes(1);
  expect(tab.onPress).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(tab.menu().actions.map((item: { title: string }) => item.title)).toEqual(['All', 'Inbox']);
  for (const view of ['All', 'Inbox']) {
    tab.select(view + 'Tab');
    expect(mockNavigate).toHaveBeenLastCalledWith('ListsTab', {
      screen: 'Tasks', params: { view: view.toLowerCase() }, pop: true,
    });
  }
  tab.button.onPress({});
  expect(tab.onPress).toHaveBeenCalledTimes(1);
  tab.unmount();
});

test('Agenda opens the saved range and reflects changes from its header', () => {
  const tab = renderTab('TodayTab');
  expect(tab.menu().actions.map((item: { title: string }) => item.title))
    .toEqual(['Today', 'Next 2 days', 'Next 3 days', 'Week']);
  tab.select('7');
  expect(mockDays).toBe(7);
  expect(mockNavigate).toHaveBeenLastCalledWith('TodayTab');
  act(() => setTodayDays(2));
  expect(tab.menu().actions.map((item: { state: string }) => item.state))
    .toEqual(['off', 'on', 'off', 'off']);
  tab.unmount();
});
