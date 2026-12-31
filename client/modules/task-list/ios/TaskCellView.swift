import ExpoModulesCore
import UIKit

struct TaskAction: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var image: String?
  @Field var checked: Bool = false
  @Field var destructive: Bool = false
  @Field var children: [TaskAction] = []

  @MainActor
  func element(choose: @escaping (String) -> Void) -> UIMenuElement {
    let icon = image.flatMap { UIImage(systemName: $0) }
    if !children.isEmpty {
      return UIMenu(title: title, image: icon, children: children.map { $0.element(choose: choose) })
    }
    return UIAction(title: title, image: icon, attributes: destructive ? .destructive : [],
                    state: checked ? .on : .off) { _ in choose(id) }
  }
}

// UIKit coordinates the two interactions on the same view. The lift is still
// provisional while the menu is visible. Only movement begins a reorder.
final class TaskCellView: ExpoView, UIContextMenuInteractionDelegate, UIDragInteractionDelegate {
  var rowKey = ""
  var actions: [TaskAction] = []
  var completedSection = false
  weak var list: TaskDropView?
  lazy var drag = UIDragInteraction(delegate: self)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
    drag.isEnabled = false
    addInteraction(drag)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    list?.cells.remove(self)
    list = nil
    guard window != nil else { return }
    var parent = superview
    while let view = parent {
      if let container = view as? TaskDropView {
        list = container
        container.cells.add(self)
        break
      }
      parent = view.superview
    }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    guard !actions.isEmpty, let list else { return nil }
    return UIContextMenuConfiguration(identifier: rowKey as NSString, previewProvider: nil) {
      [weak list, rowKey, actions] _ in
      UIMenu(children: actions.map { action in
        action.element { id in list?.onTaskAction(["source": rowKey, "action": id]) }
      })
    }
  }

  private func previewParameters() -> UIDragPreviewParameters {
    let parameters = UIDragPreviewParameters()
    parameters.backgroundColor = .clear
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: 12)
    return parameters
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
    highlightPreviewForItemWithIdentifier identifier: NSCopying
  ) -> UITargetedPreview? {
    UITargetedPreview(view: self, parameters: previewParameters())
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
    dismissalPreviewForItemWithIdentifier identifier: NSCopying
  ) -> UITargetedPreview? {
    window == nil ? nil : UITargetedPreview(view: self, parameters: previewParameters())
  }

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
    guard let list, drag.isEnabled else { return [] }
    // Nothing to export. Only the originating list can read this local drag.
    session.localContext = list
    let item = UIDragItem(itemProvider: NSItemProvider())
    item.localObject = rowKey
    return [item]
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionIsRestrictedToDraggingApplication session: UIDragSession) -> Bool {
    true
  }

  func dragInteraction(
    _ interaction: UIDragInteraction, previewForLifting item: UIDragItem, session: UIDragSession
  ) -> UITargetedDragPreview? {
    UITargetedDragPreview(view: self, parameters: previewParameters())
  }
}
