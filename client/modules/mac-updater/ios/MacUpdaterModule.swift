import ExpoModulesCore

/// JS's side of YKSparkle: whether this build updates itself, and a check on request.
public final class MacUpdaterModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MacUpdater")

    Function("isAvailable") {
      YKSparkle.available
    }

    AsyncFunction("checkForUpdates") {
      YKSparkle.checkForUpdates()
    }.runOnQueue(.main)
  }
}
