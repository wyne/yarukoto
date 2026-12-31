import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import TabMenus from '../src/navigation/TabMenus';
import { setTodayDays } from '../src/data/todayDays';
import { loadTodayDays } from '../src/data/storage';

jest.mock('expo', () => ({ requireNativeView: () => 'NativeTabMenus' }));
let mockDays = 3;
jest.mock('../src/data/storage', () => ({
  TODAY_DAYS_OPTIONS: [1, 2, 3, 7],
  loadTodayDays: () => mockDays,
  saveTodayDays: (days: number) => { mockDays = days; },
}));

test('phone tab shortcuts open whole list views and share the Agenda header range', () => {
  const navigate = jest.fn();
  const routes = ['ListsTab', 'TodayTab', 'CalendarTab', 'HabitsTab', 'BrowseTab'].map((name) => ({ name }));
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<TabMenus state={{ routes } as never} navigation={{ navigate } as never} />);
  });
  const props = () => tree.root.findByType('NativeTabMenus' as never).props;
  const select = (id: string) => act(() => { props().onSelect({ nativeEvent: { id } }); });
  expect(props().menus.slice(2)).toEqual([[], [], []]);
  for (const { id, title } of props().menus[0]) {
    select(id);
    expect(navigate).toHaveBeenLastCalledWith('ListsTab', {
      screen: 'Tasks', pop: true,
      params: { view: title.toLowerCase(), listId: undefined, folderId: undefined, tag: undefined },
    });
  }
  expect(props().menus[1].map((item: { title: string }) => item.title))
    .toEqual(['Today', 'Next 2 days', 'Next 3 days', 'Week']);
  select('7');
  expect(navigate).toHaveBeenLastCalledWith('TodayTab');
  expect(loadTodayDays()).toBe(7);
  act(() => setTodayDays(1));
  expect(props().menus[1].map((item: { selected: boolean }) => item.selected))
    .toEqual([true, false, false, false]);
  act(() => tree.unmount());
});
