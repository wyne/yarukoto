import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { BackHandler, Keyboard, View } from 'react-native';
import SidebarDrawer from '../src/components/SidebarDrawer';
import { SidebarProvider, useDrawerState, useSidebar } from '../src/navigation/SidebarContext';
import { DetailProvider } from '../src/navigation/DetailContext';
import { drawerSwipeClaimed, useClaimDrawerSwipe } from '../src/navigation/drawerSwipe';

jest.mock('react-native/Libraries/Utilities/Platform', () => {
  const Platform = { OS: 'android', Version: 35, select: (o: Record<string, unknown>) => o.android ?? o.native ?? o.default };
  return { __esModule: true, default: Platform, ...Platform };
});
jest.mock('react-native-reanimated', () => {
  const { View: RNView } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View: RNView },
    Easing: { out: () => undefined, in: () => undefined, cubic: undefined },
    makeMutable: (value: unknown) => ({ value }),
    useSharedValue: (value: unknown) => jest.requireActual('react').useRef({ value }).current,
    useAnimatedStyle: (style: () => object) => style(),
    withTiming: (value: unknown, _config: unknown, done?: (finished: boolean) => void) => {
      done?.(true);
      return value;
    },
  };
});
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: () => void) => fn() }));
jest.mock('react-native-gesture-handler', () => {
  const chain: object = new Proxy({}, { get: () => () => chain });
  return {
    Gesture: { Pan: () => chain, Tap: () => chain, Exclusive: () => chain },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    GestureHandlerRootView: () => null,
  };
});
jest.mock('react-native-screens', () => ({ FullWindowOverlay: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaInsetsContext: jest.requireActual('react').createContext(null),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('../src/components/Sidebar', () => ({ __esModule: true, default: () => null, SIDEBAR_WIDTH: 300 }));
jest.mock('../src/data/storage', () => ({
  loadSidebarRail: () => false,
  loadSidebarWidth: () => null,
  saveSidebarRail: () => undefined,
  saveSidebarWidth: () => undefined,
}));

let sidebar: ReturnType<typeof useSidebar>;
let drawer: ReturnType<typeof useDrawerState>;
function Probe() {
  sidebar = useSidebar();
  drawer = useDrawerState();
  return null;
}

let tree: ReactTestRenderer;
afterEach(() => act(() => tree.unmount()));

/** The layer the whole drawer is drawn in. */
const host = () => tree.root.findAllByType(View)[0];

describe('the drawer on Android', () => {
  it('stays mounted while shut, out of the way of touches, and answers Back while open', () => {
    let back: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
    jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      back = handler;
      return { remove: () => { back = undefined; } };
    });
    act(() => {
      tree = create(
        <DetailProvider>
          <SidebarProvider>
            <Probe />
            <SidebarDrawer {...({ state: {}, navigation: {} } as React.ComponentProps<typeof SidebarDrawer>)} />
          </SidebarProvider>
        </DetailProvider>
      );
    });
    expect(host().props.pointerEvents).toBe('none');
    expect(host().props.importantForAccessibility).toBe('no-hide-descendants');
    expect(back).toBeUndefined();

    act(() => sidebar.openDrawer());
    expect(host().props.pointerEvents).toBe('auto');
    expect(sidebar.drawerProgress.value).toBe(1);

    act(() => { expect(back?.({} as Parameters<NonNullable<typeof back>>[0])).toBe(true); });
    expect(drawer.drawerOpen).toBe(false);
    expect(sidebar.drawerProgress.value).toBe(0);
    expect(host().props.pointerEvents).toBe('none');
    expect(back).toBeUndefined();
  });
});

describe('claiming the drawer swipe', () => {
  it('holds until the last claim is given up', () => {
    const Claim = () => { useClaimDrawerSwipe(); return null; };
    const claims = (menu: boolean) => <><Claim />{menu && <Claim />}</>;
    act(() => { tree = create(claims(true)); });
    expect(drawerSwipeClaimed.value).toBe(true);
    act(() => tree.update(claims(false)));
    expect(drawerSwipeClaimed.value).toBe(true);
    act(() => tree.update(<></>));
    expect(drawerSwipeClaimed.value).toBe(false);
  });
});
