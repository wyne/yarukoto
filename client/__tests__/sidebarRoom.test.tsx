import React, { useEffect } from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { Dimensions } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { DetailProvider, useDetail } from '../src/navigation/DetailContext';
import { SidebarProvider, useScreenWidthSelector, useSidebar } from '../src/navigation/SidebarContext';

jest.mock('react-native-reanimated', () => ({
  Easing: { out: () => undefined, in: () => undefined, cubic: undefined },
  useSharedValue: (value: unknown) => ({ value }),
  withTiming: (value: unknown) => value,
}));

jest.mock('../src/data/storage', () => ({
  loadSidebarRail: () => false,
  loadSidebarWidth: () => null,
  saveSidebarRail: () => undefined,
  saveSidebarWidth: () => undefined,
}));

let seen: { wide: boolean; railOnly: boolean; width: number };
let detail: ReturnType<typeof useDetail>;
function Probe() {
  const { wide, railOnly } = useSidebar();
  const width = useScreenWidthSelector((w) => w);
  detail = useDetail();
  useEffect(() => {
    seen = { wide, railOnly, width };
  });
  return null;
}

let tree: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => tree?.unmount());
  jest.restoreAllMocks();
});

function render(width: number, right: number) {
  const size = { width, height: 700, scale: 3, fontScale: 1 };
  jest.spyOn(Dimensions, 'get').mockReturnValue(size);
  act(() => {
    tree = create(
      <SafeAreaInsetsContext.Provider value={{ top: 0, right, bottom: 34, left: 0 }}>
        <DetailProvider>
          <SidebarProvider>
            <Probe />
          </SidebarProvider>
        </DetailProvider>
      </SafeAreaInsetsContext.Provider>
    );
  });
}

describe('room beside a touch sidebar', () => {
  it('drops to the rail while a task leaves the list too little room', () => {
    render(951, 84);
    expect(seen).toEqual({ wide: true, railOnly: false, width: 951 - 84 - 300 });
    act(() => detail.openTask('t1'));
    expect(seen).toEqual({ wide: true, railOnly: true, width: 951 - 84 - 64 - 380 });
    act(() => detail.closeTask());
    expect(seen.railOnly).toBe(false);
  });

  it('keeps the full sidebar beside a task when there is room for both', () => {
    render(1280, 0);
    act(() => detail.openTask('t1'));
    expect(seen).toEqual({ wide: true, railOnly: false, width: 1280 - 300 - 380 });
  });

  it('has no sidebar to shrink on a narrow screen', () => {
    render(466, 84);
    act(() => detail.openTask('t1'));
    expect(seen).toEqual({ wide: false, railOnly: false, width: 466 - 84 });
  });
});
