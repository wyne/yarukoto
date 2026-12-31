import React, { useRef } from 'react';
import { View } from 'react-native';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { PlatformPressable } from '@react-navigation/elements';
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import NativeMenu, { type MenuAction, type MenuComponentRef } from '../components/NativeMenu';
import { TODAY_DAYS_OPTIONS } from '../data/storage';
import { TODAY_DAYS_LABEL, setTodayDays, useTodayDays } from '../data/todayDays';
import { tabNavigation } from './destinations';

export function androidMenuTabButton(name: 'ListsTab' | 'TodayTab', props: BottomTabBarButtonProps) {
  return <AndroidMenuTabButton {...props} tabName={name} />;
}

function AndroidMenuTabButton({ tabName, onLongPress, ...props }: BottomTabBarButtonProps & { tabName: 'ListsTab' | 'TodayTab' }) {
  const menu = useRef<MenuComponentRef>(null);
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const days = useTodayDays();
  const actions: MenuAction[] = tabName === 'ListsTab'
    ? [{ id: 'AllTab', title: 'All' }, { id: 'InboxTab', title: 'Inbox' }]
    : TODAY_DAYS_OPTIONS.map((day) => ({
        id: String(day),
        title: TODAY_DAYS_LABEL[day],
        state: day === days ? 'on' : 'off',
      }));

  return (
    <>
      <PlatformPressable
        {...props}
        onLongPress={(event) => {
          onLongPress?.(event);
          menu.current?.show();
        }}
      />
      {/* Anchor the dropdown at the tab's top edge. The original tab button
          handles both gestures so releasing a long press won't switch tabs. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0 }}>
        <NativeMenu
          ref={menu}
          actions={actions}
          onPressAction={({ nativeEvent: { event } }) => {
            if (event === 'AllTab' || event === 'InboxTab') {
              navigation.navigate(...tabNavigation(event));
              return;
            }
            const next = TODAY_DAYS_OPTIONS.find((day) => String(day) === event);
            if (next) {
              setTodayDays(next);
              navigation.navigate('TodayTab');
            }
          }}
        >
          <View style={{ width: 1, height: 1 }} />
        </NativeMenu>
      </View>
    </>
  );
}
