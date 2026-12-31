import ExpoModulesCore
import UIKit

public final class LayoutGateModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LayoutGate")
    View(LayoutGateView.self) {
      Prop("coverColor") { (view: LayoutGateView, color: UIColor) in
        view.cover.backgroundColor = color
      }
      Prop("breakpoint") { (view: LayoutGateView, width: Double) in
        view.breakpoint = width
      }
      Prop("settledWidth") { (view: LayoutGateView, width: Double) in
        view.settledWidth = width
      }
    }
  }
}

// Covers its content from the moment the window crosses the breakpoint until
// React has laid out for the new width. The window resizes what is on screen
// before JavaScript hears of it, so without this a phone unfolding shows the
// folded layout stretched, then the new one still finding its row heights, and
// only then the finished one.
//
// A cover, not transparency: glass that has been inside a fully transparent view
// loses its effect and doesn't get it back.
final class LayoutGateView: ExpoView {
  // React normally answers well within this. If it can't, a layout that is
  // still settling is better than an empty screen.
  private static let limit: TimeInterval = 1.5

  let cover = UIView()
  var breakpoint: CGFloat = 0
  var settledWidth: CGFloat = 0 {
    didSet { openIfSettled() }
  }
  private var width: CGFloat = 0
  private var closing = 0
  private var closed = false

  override func layoutSubviews() {
    super.layoutSubviews()
    cover.frame = bounds
    let next = bounds.width
    guard next > 0, next != width else { return }
    let crossed = width > 0 && (width >= breakpoint) != (next >= breakpoint)
    width = next
    // The system also resizes an app in the background, to take its picture, and
    // React isn't told about those.
    if crossed, UIApplication.shared.applicationState == .active { close() }
    openIfSettled()
  }

  private func close() {
    closed = true
    closing += 1
    let current = closing
    cover.layer.removeAllAnimations()
    UIView.performWithoutAnimation {
      cover.alpha = 1
      // Last, so React's own children keep their places below it.
      addSubview(cover)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.limit) { [weak self] in
      if self?.closing == current { self?.open() }
    }
  }

  private func openIfSettled() {
    if abs(settledWidth - width) < 1 { open() }
  }

  private func open() {
    guard closed else { return }
    closed = false
    let current = closing
    UIView.animate(withDuration: 0.12) {
      self.cover.alpha = 0
    } completion: { _ in
      if self.closing == current { self.cover.removeFromSuperview() }
    }
  }
}
