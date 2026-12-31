import ExpoModulesCore
import UIKit

public final class TabMenusModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TabMenus")
    View(TabMenusView.self) {
      Events("onSelect")
      Prop("menus") { (view: TabMenusView, menus: [[TabChoice]]) in
        view.menus = menus
      }
      AsyncFunction("syncSelection") { (view: TabMenusView) in
        view.syncSelection()
      }
    }
  }
}

struct TabChoice: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var selected: Bool = false
}

// Mounted beside the navigator. UIKit owns the buttons and continues to handle
// taps and sliding between tabs. Only a context menu selection goes to React.
final class TabMenusView: ExpoView, UIContextMenuInteractionDelegate {
  let onSelect = EventDispatcher()
  var menus: [[TabChoice]] = [] {
    didSet { scheduleAttachment() }
  }
  private var tabInteractions: [(menu: UIContextMenuInteraction, index: Int)] = []
  private var scheduled = false

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      for (menu, _) in tabInteractions { menu.view?.removeInteraction(menu) }
      tabInteractions.removeAll()
    } else {
      scheduleAttachment()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    scheduleAttachment()
  }

  private func scheduleAttachment() {
    guard !scheduled, window != nil else { return }
    scheduled = true
    DispatchQueue.main.async { [weak self] in
      self?.scheduled = false
      self?.attach()
    }
  }

  private func controller(in view: UIView) -> UITabBarController? {
    if let tabs = view.next as? UITabBarController { return tabs }
    for child in view.subviews {
      if let tabs = controller(in: child) { return tabs }
    }
    return nil
  }

  // The first tab tapped after the window changes size, as when a phone folds,
  // can come to the front without the navigator hearing of it. Setting the
  // selection to what it already is has the navigator compare the two and
  // report the difference. When they agree, nothing happens.
  func syncSelection() {
    guard window != nil, let parent = superview, let tabs = controller(in: parent) else { return }
    let index = tabs.selectedIndex
    if index != NSNotFound { tabs.selectedIndex = index }
  }

  private func attach(retries: Int = 4) {
    defer {
      if window != nil, tabInteractions.isEmpty, retries > 0 {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
          self?.attach(retries: retries - 1)
        }
      }
    }
    guard window != nil, let parent = superview, let tabs = controller(in: parent),
          !menus.isEmpty, tabs.tabBar.items?.count == menus.count else { return }
    let bar = tabs.tabBar
    let vertical = bar.bounds.height > bar.bounds.width
    let rtl = bar.effectiveUserInterfaceLayoutDirection == .rightToLeft

    // Liquid Glass can render the buttons alongside the bar, with a second
    // copy for the selected state. Stay outside the individual tab screens
    // and only accept a full row or column inside the tab bar's footprint.
    func visit(_ view: UIView) {
      let buttons = view.subviews.compactMap { $0 as? UIControl }
      if buttons.count == menus.count && buttons.allSatisfy({ button in
        bar.bounds.contains(view.convert(button.center, to: bar))
      }) {
        let ordered = buttons.sorted {
          if vertical { return $0.center.y < $1.center.y }
          return rtl ? $0.center.x > $1.center.x : $0.center.x < $1.center.x
        }
        for (index, button) in ordered.enumerated() where !menus[index].isEmpty {
          if tabInteractions.contains(where: { $0.menu.view === button }) { continue }
          let menu = UIContextMenuInteraction(delegate: self)
          button.addInteraction(menu)
          tabInteractions.append((menu, index))
        }
      }
      for child in view.subviews where !(child.next is UIViewController) {
        visit(child)
      }
    }
    tabInteractions.removeAll { $0.menu.view == nil }
    visit(tabs.view)
  }

  // UIKit's default preview lifts a copy of the button above the selected
  // tab. Anchor the menu to the same bounds without lifting any artwork.
  private func tabAnchor(_ interaction: UIContextMenuInteraction) -> UITargetedPreview? {
    guard let button = interaction.view, let window = button.window else { return nil }
    let frame = button.convert(button.bounds, to: window)
    let target = UIPreviewTarget(container: window, center: CGPoint(x: frame.midX, y: frame.midY))
    let parameters = UIPreviewParameters()
    parameters.backgroundColor = .clear
    parameters.shadowPath = UIBezierPath()
    let anchor = UIView(frame: CGRect(origin: .zero, size: frame.size))
    return UITargetedPreview(view: anchor, parameters: parameters, target: target)
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    highlightPreviewForItemWithIdentifier identifier: NSCopying
  ) -> UITargetedPreview? {
    tabAnchor(interaction)
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configuration: UIContextMenuConfiguration,
    dismissalPreviewForItemWithIdentifier identifier: NSCopying
  ) -> UITargetedPreview? {
    tabAnchor(interaction)
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    guard let index = tabInteractions.first(where: { $0.menu === interaction })?.index,
          menus.indices.contains(index) else { return nil }
    let choices = menus[index]
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      UIMenu(children: choices.map { choice in
        UIAction(title: choice.title, state: choice.selected ? .on : .off) { [weak self] _ in
          self?.onSelect(["id": choice.id])
        }
      })
    }
  }
}
