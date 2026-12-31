import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { ColorValue, Platform, ViewProps } from 'react-native';
import { MAC } from '../../src/data/platform';

export interface LayoutGateProps extends ViewProps {
  /** Drawn over the app while it settles. */
  coverColor: ColorValue;
  /** The window width at which the app changes shape. */
  breakpoint: number;
  /** The window width React last finished laying out for. */
  settledWidth: number;
}

/** Null where there is nothing to hide, and on builds from before the module. */
export const NativeLayoutGate = Platform.OS === 'ios' && !MAC && requireOptionalNativeModule('LayoutGate')
  ? requireNativeView<LayoutGateProps>('LayoutGate')
  : null;
