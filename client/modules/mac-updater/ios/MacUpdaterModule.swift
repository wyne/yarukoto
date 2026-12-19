import ExpoModulesCore

/// JS's side of YKSparkle: whether this build updates itself, a pending update, and a check on request.
public final class MacUpdaterModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MacUpdater")

    Events("onPendingUpdate")

    OnStartObserving { [weak self] in
      DispatchQueue.main.async {
        YKSparkle.onPendingVersionChange = { version in
          let value: Any = (version as Any?) ?? NSNull()
          self?.sendEvent("onPendingUpdate", ["version": value])
        }
      }
    }

    OnStopObserving {
      DispatchQueue.main.async {
        YKSparkle.onPendingVersionChange = nil
      }
    }

    Function("isAvailable") {
      YKSparkle.available
    }

    Function("getPendingVersion") { () -> String? in
      YKSparkle.pendingVersion
    }

    AsyncFunction("checkForUpdates") {
      YKSparkle.checkForUpdates()
    }.runOnQueue(.main)
  }
}
