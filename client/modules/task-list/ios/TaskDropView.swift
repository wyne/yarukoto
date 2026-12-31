import ExpoModulesCore
import UIKit

// A single drop target covers the gaps, headers and the space below a short
// list. Only mounted cells participate in hit testing, even on a long list.
final class TaskDropView: ExpoView, UIDropInteractionDelegate {
  let onTaskDrag = EventDispatcher()
  let onTaskAction = EventDispatcher()
  let cells = NSHashTable<TaskCellView>.weakObjects()

  private struct Position: Equatable {
    let source: String
    let anchor: String
    let after: Bool

    func event(_ phase: String) -> [String: Any] {
      ["phase": phase, "source": source, "anchor": anchor, "after": after]
    }
  }

  private var position: Position?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIDropInteraction(delegate: self))
  }

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    session.localDragSession?.localContext as? TaskDropView === self
  }

  private func destination(_ session: UIDropSession) -> Position? {
    guard let source = session.items.first?.localObject as? String else { return nil }
    let y = session.location(in: self).y
    // The source is an empty slot while lifted. Ignore it so the other rows
    // can move around that slot without changing the proposed insertion.
    var nearest: TaskCellView?
    var distance = CGFloat.infinity
    var after = false
    for cell in cells.allObjects where cell.rowKey != source && !cell.bounds.isEmpty {
      let rect = cell.convert(cell.bounds, to: self)
      let delta = y - rect.midY
      if cell.completedSection && delta > 0 { return nil }
      if abs(delta) < distance {
        nearest = cell
        distance = abs(delta)
        after = delta > 0
      }
    }
    guard let nearest else { return nil }
    return Position(source: source, anchor: nearest.rowKey, after: after)
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    let next = destination(session)
    if next != position {
      if let next { onTaskDrag(next.event("hover")) }
      else { cancel() }
      position = next
    }
    let proposal = UIDropProposal(operation: next == nil ? .cancel : .move)
    proposal.prefersFullSizePreview = true
    return proposal
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    if let position { onTaskDrag(position.event("drop")) }
    position = nil
  }

  func dropInteraction(
    _ interaction: UIDropInteraction, previewForDropping item: UIDragItem,
    withDefault defaultPreview: UITargetedDragPreview
  ) -> UITargetedDragPreview? {
    guard let key = item.localObject as? String,
          let cell = cells.allObjects.first(where: { $0.rowKey == key }) else { return nil }
    let center = cell.convert(CGPoint(x: cell.bounds.midX, y: cell.bounds.midY), to: self)
    return defaultPreview.retargetedPreview(with: UIDragPreviewTarget(container: self, center: center))
  }

  private func cancel() {
    if let position { onTaskDrag(position.event("cancel")) }
    position = nil
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) { cancel() }
  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) { cancel() }
}
