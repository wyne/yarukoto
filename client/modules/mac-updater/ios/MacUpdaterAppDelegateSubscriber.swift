import ExpoModulesCore
import UIKit

/**
 Starts the updater as launch finishes, before JS has started, so a scheduled
 check doesn't wait on the bundle and the app's own state can't hold it up.
 */
public class MacUpdaterAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    YKSparkle.start()
    return true
  }
}
