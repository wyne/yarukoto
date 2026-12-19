import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo';

type MacUpdaterEvents = {
  /** The pending update changed: found by a scheduled check, or installed or skipped. */
  onPendingUpdate: (event: { version: string | null }) => void;
};

declare class MacUpdaterModule extends NativeModule<MacUpdaterEvents> {
  /**
   * True in a Mac release build that carries Sparkle, once it has started. False
   * on a phone, and in a development build, which updates by the release page.
   */
  isAvailable(): boolean;
  /** The version a scheduled check found and the person hasn't installed or skipped. */
  getPendingVersion(): string | null;
  /** Checks now; Sparkle's own window shows what it found and installs it. */
  checkForUpdates(): Promise<void>;
}

/** iOS builds only; null on web and Android. See ios/YKSparkle.m. */
export default requireOptionalNativeModule<MacUpdaterModule>('MacUpdater');
