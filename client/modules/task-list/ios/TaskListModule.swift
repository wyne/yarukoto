import ExpoModulesCore
import UIKit

public final class TaskListModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TaskList")

    View(TaskDropView.self) {
      Events("onTaskDrag", "onTaskAction")
    }

    View(TaskCellView.self) {
      Prop("rowKey") { (view, key: String) in view.rowKey = key }
      Prop("actions") { (view, actions: [TaskAction]) in view.actions = actions }
      Prop("draggable") { (view, enabled: Bool) in view.drag.isEnabled = enabled }
      Prop("completedSection") { (view, completed: Bool) in view.completedSection = completed }
    }
  }
}
