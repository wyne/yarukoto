import {
  IOS_NATIVE_TAB_BAR_HEIGHT,
  nativeFloatingControlBottom,
  nativeTabBarClearance,
} from '../src/navigation/nativeTabBarLayout';

describe('native tab bar clearance', () => {
  it('clears a tab bar along the bottom', () => {
    expect(nativeTabBarClearance({ left: 0, right: 0, bottom: 34 })).toBe(34 + IOS_NATIVE_TAB_BAR_HEIGHT);
  });

  it('only clears the home indicator when the bar stands in a side strip', () => {
    expect(nativeTabBarClearance({ left: 0, right: 84, bottom: 34 })).toBe(34);
    expect(nativeFloatingControlBottom({ left: 84, right: 0, bottom: 34 })).toBe(34);
  });

  it('clears the bottom bar on a phone in landscape, inset equally on both sides', () => {
    const landscape = { left: 62, right: 62, bottom: 21 };
    expect(nativeTabBarClearance(landscape)).toBe(21 + IOS_NATIVE_TAB_BAR_HEIGHT);
    expect(nativeFloatingControlBottom(landscape)).toBe(21 + IOS_NATIVE_TAB_BAR_HEIGHT);
  });
});
