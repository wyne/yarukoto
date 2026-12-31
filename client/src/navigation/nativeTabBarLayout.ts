import { Platform } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';

export const ANDROID_TAB_BAR_HEIGHT = 64;
export const IOS_NATIVE_TAB_BAR_HEIGHT = 72;
export const ANDROID_FLOATING_CONTROL_GAP = 12;

type Insets = Pick<EdgeInsets, 'left' | 'right' | 'bottom'>;

/** Room for a floating button and its margin, which the Duo's strip has and no other inset does. */
const SIDE_STRIP_MIN_WIDTH = 76;

/**
 * Whether iOS stands the tab bar in a strip down the side of the screen, as it
 * does on a folded iPhone Duo. The strip arrives as an inset on that side alone.
 * Any other iPhone in landscape is inset equally on both, for its camera and
 * corners, and keeps its tab bar along the bottom.
 */
const tabBarAtSide = (insets: Insets) =>
  Platform.OS === 'ios' && Math.abs(insets.right - insets.left) >= SIDE_STRIP_MIN_WIDTH;

/** Bottom edge for controls that sit above the system tab bar, such as the task FAB. */
export function nativeTabBarClearance(insets: Insets): number {
  if (tabBarAtSide(insets)) return insets.bottom;
  return insets.bottom + (Platform.OS === 'android' ? ANDROID_TAB_BAR_HEIGHT : IOS_NATIVE_TAB_BAR_HEIGHT);
}

/** Bottom offset for floating controls inside the current screen's visible frame. */
export function nativeFloatingControlBottom(insets: Insets): number {
  return Platform.OS === 'android' ? ANDROID_FLOATING_CONTROL_GAP : nativeTabBarClearance(insets);
}

/** From the bottom of the window to the top of the tab bar standing in a folded iPhone Duo's strip. */
const IOS_SIDE_TAB_BAR_TOP = 286;

/**
 * Whether the window keeps a strip clear down its right side that is wide enough
 * for a floating button. An iPhone Duo does, folded or open in landscape. A
 * phone on its side has an inset too, but the same one on both sides.
 */
export const hasSideGutter = (insets: Pick<EdgeInsets, 'left' | 'right'>) =>
  Platform.OS === 'ios' && insets.right - insets.left >= SIDE_STRIP_MIN_WIDTH;

/** Bottom offset for a control in the side gutter: above the tab bar, or in its place where there is none. */
export const sideGutterControlBottom = (wide: boolean) => (wide ? 24 : IOS_SIDE_TAB_BAR_TOP + 12);

/** Leaves the final task fully scrollable above the translucent system bar. */
export const NATIVE_TAB_CONTENT_PADDING = 120;

/**
 * How far past `nativeTabBarClearance` a scroller has to carry its content for
 * the last row to come out from under the task FAB: the button's own height,
 * plus room to read the row once it has.
 *
 * The two compose. A scroller running to the screen edge needs both — the
 * clearance to get out from under the tab bar and this to get past the button
 * standing on it. One already held off the bottom by the clearance needs only
 * this. Neither stops anything scrolling *beneath* the FAB; they decide where
 * the content is allowed to come to rest.
 */
export const NATIVE_FAB_CLEARANCE = 56 + 16;
