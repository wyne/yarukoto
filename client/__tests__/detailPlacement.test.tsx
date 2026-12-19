import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  DetailPlacement,
  DetailProvider,
  useDetailPlacement,
  useHideDetailWhileFocused,
  useOverlayDetailWhileFocused,
} from '../src/navigation/DetailContext';

type Routes = { Plan: undefined; Habits: undefined; List: undefined };
const Tab = createBottomTabNavigator<Routes>();

function Plan() {
  useOverlayDetailWhileFocused();
  return null;
}
function Habits() {
  useHideDetailWhileFocused();
  return null;
}
function List() {
  return null;
}

let seen: DetailPlacement = 'beside';
function Probe() {
  seen = useDetailPlacement();
  return null;
}

let tree: ReactTestRenderer | undefined;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
  jest.useRealTimers();
});

function renderTabs(initial: keyof Routes) {
  const ref = createNavigationContainerRef<Routes>();
  act(() => {
    tree = create(
      <DetailProvider>
        <Probe />
        <NavigationContainer ref={ref}>
          <Tab.Navigator initialRouteName={initial} tabBar={() => null} screenOptions={{ headerShown: false }}>
            <Tab.Screen name="Plan" component={Plan} />
            <Tab.Screen name="Habits" component={Habits} />
            <Tab.Screen name="List" component={List} />
          </Tab.Navigator>
        </NavigationContainer>
      </DetailProvider>
    );
  });
  const go = (name: keyof Routes) =>
    act(() => {
      ref.navigate(name);
      jest.runOnlyPendingTimers();
    });
  return go;
}

// Each tab mounts the first time it is visited, and its focus effect runs before
// the navigator blurs the tab it replaces: the departing tab must not reset it.
describe('detail placement across tabs', () => {
  it('keeps Habits hidden on a first visit from Plan', () => {
    const go = renderTabs('Plan');
    expect(seen).toBe('over');
    go('Habits');
    expect(seen).toBe('none');
    go('List');
    expect(seen).toBe('beside');
  });

  it('keeps Plan over on a first visit from Habits', () => {
    const go = renderTabs('Habits');
    expect(seen).toBe('none');
    go('Plan');
    expect(seen).toBe('over');
    go('Habits');
    expect(seen).toBe('none');
    go('List');
    expect(seen).toBe('beside');
  });
});
