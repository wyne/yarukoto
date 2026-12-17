import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo';

declare class MacUpdaterModule extends NativeModule {
  /**
   * True in a Mac release build that carries Sparkle, once it has started. False
   * on a phone, and in a development build, which updates by the release page.
   */
  isAvailable(): boolean;
  /** Checks now; Sparkle's own window shows what it found and installs it. */
  checkForUpdates(): Promise<void>;
}

/** iOS builds only; null on web and Android. See ios/YKSparkle.m. */
export default requireOptionalNativeModule<MacUpdaterModule>('MacUpdater');
