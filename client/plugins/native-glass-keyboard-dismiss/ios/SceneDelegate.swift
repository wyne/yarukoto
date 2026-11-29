import UIKit
import React

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory else {
      return
    }

    #if targetEnvironment(macCatalyst)
    // A window can narrow to a phone's width, which the narrow layout is built
    // for, so it fits beside other windows. Set rather than left to the system,
    // so the floor is what the layout handles. In the scene's own points, which
    // the Mac draws at 77%: about 320 by 370 on screen.
    windowScene.sizeRestrictions?.minimumSize = CGSize(width: 420, height: 480)

    // No title in the title bar, only the window buttons. The sidebar heads the
    // window with the app's name and the list names the view, so a title there
    // repeated one of them. Hidden with no toolbar, the bar stops taking a strip
    // of its own and the window's panes run up behind the buttons.
    if let titlebar = windowScene.titlebar {
      titlebar.titleVisibility = .hidden
      titlebar.toolbar = nil
    }
    #endif

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: nil
    )

    #if targetEnvironment(macCatalyst)
    // After the window has a size, so its own safe area is known.
    DispatchQueue.main.async { Self.clearTitlebar(window) }
    #endif

    if let urlContext = connectionOptions.urlContexts.first {
      RCTLinkingManager.application(
        UIApplication.shared,
        open: urlContext.url,
        options: [:]
      )
    }

    if let userActivity = connectionOptions.userActivities.first {
      RCTLinkingManager.application(
        UIApplication.shared,
        continue: userActivity,
        restorationHandler: { _ in }
      )
    }
  }

  #if targetEnvironment(macCatalyst)
  /// The band the hidden title bar leaves at the top, in the scene's points:
  /// the Mac's 28-point title bar at the 77% the scene is drawn at.
  static let titlebarBand: CGFloat = 36

  /// Keeps the window buttons clear of the content, through the safe area every
  /// screen already pads its top by for a phone's status bar. Topped up rather
  /// than added, in case the system already reports part of the band.
  static func clearTitlebar(_ window: UIWindow) {
    guard let root = window.rootViewController else { return }
    let reported = window.safeAreaInsets.top
    root.additionalSafeAreaInsets.top = max(0, titlebarBand - reported)
  }

  func windowScene(
    _ windowScene: UIWindowScene,
    didUpdate previousCoordinateSpace: UICoordinateSpace,
    interfaceOrientation previousInterfaceOrientation: UIInterfaceOrientation,
    traitCollection previousTraitCollection: UITraitCollection
  ) {
    if let window { Self.clearTitlebar(window) }
  }
  #endif

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      RCTLinkingManager.application(
        UIApplication.shared,
        open: context.url,
        options: [:]
      )
    }
  }

  func scene(
    _ scene: UIScene,
    continue userActivity: NSUserActivity
  ) {
    RCTLinkingManager.application(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in }
    )
  }
}
