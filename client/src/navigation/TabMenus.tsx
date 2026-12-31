import React, { Ref, RefAttributes } from 'react';
import { requireNativeView } from 'expo';
import { NativeSyntheticEvent, Platform, ViewProps } from 'react-native';
import type { NativeBottomTabBarProps } from '@react-navigation/bottom-tabs/unstable';
import { TODAY_DAYS_OPTIONS } from '../data/storage';
import { TODAY_DAYS_LABEL, setTodayDays, useTodayDays } from '../data/todayDays';
import { tabNavigation } from './destinations';

type Choice = { id: string; title: string; selected: boolean };
/** `syncSelection` has the navigator report the tab on screen if it missed the change. */
export type TabMenusHandle = { syncSelection: () => Promise<void> };
interface Props extends ViewProps, RefAttributes<TabMenusHandle> {
  menus: Choice[][];
  onSelect: (event: NativeSyntheticEvent<{ id: string }>) => void;
}

const NativeTabMenus = Platform.OS === 'ios' ? requireNativeView<Props>('TabMenus') : null;

export default function TabMenus({
  state,
  navigation,
  ref,
}: Pick<NativeBottomTabBarProps, 'state' | 'navigation'> & { ref?: Ref<TabMenusHandle> }) {
  const days = useTodayDays();
  if (!NativeTabMenus) return null;

  const menus = state.routes.map(({ name }) => {
    if (name === 'ListsTab') {
      return [
        { id: 'AllTab', title: 'All', selected: false },
        { id: 'InboxTab', title: 'Inbox', selected: false },
      ];
    }
    if (name === 'TodayTab') {
      return TODAY_DAYS_OPTIONS.map((d) => ({
        id: String(d),
        title: TODAY_DAYS_LABEL[d],
        selected: d === days,
      }));
    }
    return [];
  });

  return (
    <NativeTabMenus
      ref={ref}
      pointerEvents="none"
      style={{ position: 'absolute' }}
      menus={menus}
      onSelect={({ nativeEvent: { id } }) => {
        if (id === 'AllTab' || id === 'InboxTab') {
          navigation.navigate(...tabNavigation(id));
          return;
        }
        const next = TODAY_DAYS_OPTIONS.find((d) => String(d) === id);
        if (next) {
          setTodayDays(next);
          navigation.navigate('TodayTab');
        }
      }}
    />
  );
}
